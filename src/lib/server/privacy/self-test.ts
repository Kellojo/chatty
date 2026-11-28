/**
 * Runs the privacy self-test: every sample message through the Decisions
 * model with the chat check's questions, keeping each question's probability
 * so Settings → Private data can show what the model catches and misses.
 */
import {
	PRIVACY_TEST_CASES,
	type PrivacyTestCase,
	type PrivacyTestReport,
	type PrivacyTestResult
} from '$lib/privacy-self-test.js';
import type { Db } from '../db/index.js';
import { findRoleModel, type ModelRow } from '../db/repo/models.js';
import { getProvider } from '../db/repo/providers.js';
import { forwardDecisions } from '../decisions/handler.js';
import { canClassify, CHAT_PROFILE } from './classify.js';

/** A case that takes longer than this counts as failed, so a stuck model can't hold the run. */
const CASE_TIMEOUT_MS = 30_000;

/** No trusted Decisions model: the test would have to send the samples somewhere untrusted. */
export class SelfTestUnavailableError extends Error {}

export async function runPrivacySelfTest(
	db: Db,
	cases: readonly PrivacyTestCase[] = PRIVACY_TEST_CASES
): Promise<PrivacyTestReport> {
	const role = canClassify(db) ? findRoleModel(db, 'decisions') : undefined;
	if (!role) {
		throw new SelfTestUnavailableError(
			'Needs a Decisions model on a provider trusted with private data'
		);
	}
	const startedAt = Date.now();
	const results: PrivacyTestResult[] = new Array(cases.length);
	// As many at a time as the chat check runs windows.
	let next = 0;
	const worker = async () => {
		while (next < cases.length) {
			const i = next++;
			results[i] = await runCase(role, cases[i]);
		}
	};
	await Promise.all(Array.from({ length: Math.max(1, CHAT_PROFILE.concurrency) }, worker));
	return {
		model: `${role.display_name || role.model_id} (${getProvider(db, role.provider_id)?.name ?? 'unknown provider'})`,
		threshold: CHAT_PROFILE.threshold,
		questions: CHAT_PROFILE.questions.map((q) => ({ name: q.name, label: q.label })),
		results,
		durationMs: Date.now() - startedAt
	};
}

async function runCase(role: ModelRow, testCase: PrivacyTestCase): Promise<PrivacyTestResult> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		const call = askModel(role, testCase.text);
		const timeout = new Promise<never>((_, reject) => {
			timer = setTimeout(() => reject(new Error('Timed out')), CASE_TIMEOUT_MS);
		});
		return { ...testCase, scores: await Promise.race([call, timeout]) };
	} catch (e) {
		return { ...testCase, scores: null, error: e instanceof Error ? e.message : String(e) };
	} finally {
		clearTimeout(timer);
	}
}

/** Each chat-check question's probability for `text`. */
async function askModel(role: ModelRow, text: string): Promise<Record<string, number>> {
	const questions = CHAT_PROFILE.questions;
	// The samples are treated as private, like real messages: they only reach trusted providers.
	const res = await forwardDecisions(
		{
			model: role.model_id,
			input: text,
			questions: questions.map((q) => ({
				type: 'predicate' as const,
				name: q.name,
				instructions: q.instructions
			}))
		},
		{ tainted: true, reason: 'privacy self-test' },
		{ providerId: role.provider_id, modelId: role.model_id }
	);
	if (!res.ok) throw new Error(`Decisions call failed with ${res.status}`);
	const body = (await res.json()) as { answers?: unknown };
	if (!Array.isArray(body.answers)) throw new Error('Decisions reply has no answers');
	const scores: Record<string, number> = {};
	for (const a of body.answers as { name?: unknown; probability?: unknown }[]) {
		if (typeof a?.name === 'string' && typeof a.probability === 'number') {
			scores[a.name] = a.probability;
		}
	}
	const unread = questions.filter((q) => typeof scores[q.name] !== 'number');
	if (unread.length > 0) {
		throw new Error(`No probability for ${unread.map((q) => q.name).join(', ')}`);
	}
	return scores;
}
