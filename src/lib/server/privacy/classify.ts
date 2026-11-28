/**
 * Automatic privacy classification: asks the Decisions role model whether a
 * text holds sensitive personal data. Only used when that model only reaches
 * providers trusted with private data, since classifying means sending the
 * text to it. Its answer can only add the private flag, never remove it.
 */
import type { RequestSource } from '$lib/types.js';
import type { Db } from '../db/index.js';
import { findRoleModel } from '../db/repo/models.js';
import { createProxyRequest, finalizeProxyRequest } from '../db/repo/proxy-requests.js';
import { DecisionsError, forwardDecisions, type DecisionsRequest } from '../decisions/handler.js';
import { createLogger } from '../logger.js';
import { roleTrusted } from './models.js';
import { detectWithPresidio } from './presidio.js';

const log = createLogger('privacy');

/** Characters per classification call; longer texts are checked window by window. */
const WINDOW = 6000;
/** Windows overlap by this much, so a detail on a window boundary is seen whole. */
const OVERLAP = 200;
/** The most calls for one text; past that, windows are spread evenly over it. */
const MAX_WINDOWS = 8;

/**
 * The windows of `text` to classify: all of it when it fits in MAX_WINDOWS,
 * else MAX_WINDOWS windows spread from the start to the end.
 */
export function classificationWindows(text: string): string[] {
	if (text.length <= WINDOW) return [text];
	const step = WINDOW - OVERLAP;
	const starts: number[] = [];
	for (let at = 0; at < text.length - OVERLAP; at += step) starts.push(at);
	const picked =
		starts.length <= MAX_WINDOWS
			? starts
			: Array.from({ length: MAX_WINDOWS }, (_, i) =>
					Math.round((i * (text.length - WINDOW)) / (MAX_WINDOWS - 1))
				);
	return picked.map((at) => text.slice(at, at + WINDOW));
}

/** One yes/no question per kind of sensitive data, with the label a person sees. */
export interface ClassifyQuestion {
	name: string;
	label: string;
	instructions: string;
}

const HEALTH: ClassifyQuestion = {
	name: 'health',
	label: 'health',
	instructions:
		'Does the text contain health information about a person, such as illnesses, symptoms, medication, diagnoses, mental health or pregnancy?'
};
const MONEY: ClassifyQuestion = {
	name: 'money',
	label: 'money',
	instructions:
		'Does the text contain personal financial details, such as income, debts, account or card numbers, tax details or specific amounts a person owns or owes?'
};
const CONTACT: ClassifyQuestion = {
	name: 'contact',
	label: 'contact details',
	instructions:
		'Does the text contain contact or identification details of a person, such as an email address, phone number, home address, or ID, passport, insurance or account numbers?'
};
/** Chat text is full of business and example contact data, so chats ask about private people only. */
const PERSONAL_CONTACT: ClassifyQuestion = {
	name: 'contact',
	label: 'contact details',
	instructions:
		'Does the text give contact or identification details of a private person (the writer or someone they know), such as a personal email, phone number, home address, or ID, passport, insurance or bank account numbers? Company, support or public addresses, and placeholder or example data (example.com, 555 numbers, sample code) do not count.'
};
const BIRTHDATE: ClassifyQuestion = {
	name: 'birthdate',
	label: 'a birth date',
	instructions: "Does the text give a person's date of birth or birthday?"
};
/** Chats ask about public figures' birthdays; only private people's count there. */
const PERSONAL_BIRTHDATE: ClassifyQuestion = {
	name: 'birthdate',
	label: 'a birth date',
	instructions:
		'Does the text give the date of birth of a private person (the writer or someone they know)? Birthdays of public figures and historical people do not count.'
};
const NAME: ClassifyQuestion = {
	name: 'name',
	label: 'a full name',
	instructions:
		'Does the text mention a private person by their full name (first and last name)? Well-known public figures, authors and historical people do not count.'
};
const PEOPLE: ClassifyQuestion = {
	name: 'people',
	label: 'specific people',
	instructions:
		'Does the text describe specific private people, such as family or household members, children, friends or colleagues, with names, ages, roles or relationships?'
};
const SECRETS: ClassifyQuestion = {
	name: 'secrets',
	label: 'secrets',
	instructions: 'Does the text contain passwords, PINs, API keys, login details or other secrets?'
};
/** Chats are full of sample code: placeholder keys aren't secrets. */
const REAL_SECRETS: ClassifyQuestion = {
	name: 'secrets',
	label: 'secrets',
	instructions:
		'Does the text contain real passwords, PINs, API keys, login details or other secrets? Placeholders and example values (such as "sk-EXAMPLE", "your-api-key", "test@example.com", "555-0100" in sample code) do not count.'
};
const INTIMATE: ClassifyQuestion = {
	name: 'intimate',
	label: 'personal matters',
	instructions:
		'Does the text contain intimate or sensitive personal matters, such as relationships, family conflicts, sexuality, religion, political views or legal trouble?'
};

/** Which questions a check asks, and from which probability an answer counts as yes. */
export interface ClassifyProfile {
	questions: readonly ClassifyQuestion[];
	threshold: number;
	/** Windows classified at the same time (long texts). */
	concurrency: number;
}

/**
 * Memory notes: any personally identifiable information counts. PII is split
 * into narrow questions (contact details, birth dates, full names, specific
 * people) because a small decision model answers those far more reliably than
 * one broad one. The threshold is low on purpose: with `laya`, PII notes scored
 * 0.32-1.0 and harmless ones at most 0.23 (a famous person's name).
 */
export const MEMORY_PROFILE: ClassifyProfile = Object.freeze({
	questions: [HEALTH, MONEY, CONTACT, BIRTHDATE, NAME, PEOPLE, SECRETS, INTIMATE],
	threshold: 0.3,
	concurrency: 1
});

/**
 * Chat messages: only the hard identifiers, with a stricter bar. Asked of every
 * message in a public chat, the memory questions about people and personal
 * matters would flip ordinary chats ("my colleague asked me…") private, and on
 * an untrusted model refuse them. Tune the threshold with
 * `scripts/eval-chat-privacy.ts` against the Decisions model in use.
 */
export const CHAT_PROFILE: ClassifyProfile = Object.freeze({
	questions: [HEALTH, MONEY, PERSONAL_CONTACT, PERSONAL_BIRTHDATE, REAL_SECRETS],
	threshold: 0.6,
	concurrency: 4
});

/** Whether automatic classification can run: a Decisions model that only reaches trusted providers. */
export function canClassify(db: Db): boolean {
	return roleTrusted(db, 'decisions');
}

/**
 * A predicate answer's verdict: a probability (yes from `threshold` up), or a
 * boolean (or "yes"/"no") in whatever field the provider uses; null when it
 * holds none of these, so an answer the check can't read never passes for
 * "nothing sensitive".
 */
export function verdictOf(
	answer: Record<string, unknown>,
	threshold = MEMORY_PROFILE.threshold
): boolean | null {
	if (typeof answer.probability === 'number') return answer.probability >= threshold;
	for (const key of ['value', 'answer', 'result', 'choice', 'predicate']) {
		const v = answer[key];
		if (typeof v === 'boolean') return v;
		if (typeof v === 'string' && /^(true|yes)$/i.test(v.trim())) return true;
		if (typeof v === 'string' && /^(false|no)$/i.test(v.trim())) return false;
	}
	return null;
}

/**
 * Who a classification is for, so each call shows in the requests log. Only
 * these ids are logged, never the text.
 */
export interface ClassifyContext {
	userId: string;
	source?: RequestSource;
	conversationId?: string | null;
	runId?: string | null;
	messageId?: string | null;
}

/**
 * The kinds of sensitive data the text holds ("health", "money"…), [] when
 * none, or null when it couldn't be classified (no trusted Decisions model,
 * or the call failed). Callers treat null as "leave it as it is". With a
 * `context`, every call is logged as a request of that user.
 *
 * With Presidio set up, it checks the text alongside the model. Its hits
 * count even when the model fails, since a hit only ever adds the flag.
 */
export async function classifySensitive(
	db: Db,
	text: string,
	profile: ClassifyProfile = MEMORY_PROFILE,
	context?: ClassifyContext
): Promise<string[] | null> {
	const input = text.trim();
	if (!input) return null;
	const [decided, detected] = await Promise.all([
		classifyWithDecisions(db, input, profile, context),
		detectWithPresidio(db, input)
	]);
	if (decided === null && !detected?.length) return null;
	const found = new Set([...(decided ?? []), ...(detected ?? [])]);
	return profile.questions.filter((q) => found.has(q.label)).map((q) => q.label);
}

/** The Decisions model's labels for `input`, or null when any window fails. */
async function classifyWithDecisions(
	db: Db,
	input: string,
	profile: ClassifyProfile,
	context: ClassifyContext | undefined
): Promise<string[] | null> {
	const found = new Set<string>();
	// A long text's details can be anywhere in it, so every window is checked,
	// `profile.concurrency` at a time. Any failed window fails the whole check,
	// so it is never recorded as done.
	const windows = classificationWindows(input);
	const step = Math.max(1, profile.concurrency);
	for (let at = 0; at < windows.length; at += step) {
		const batch = await Promise.all(
			windows.slice(at, at + step).map((window) => {
				// Read for every call: an admin may change or untrust the model meanwhile.
				const role = canClassify(db) ? findRoleModel(db, 'decisions') : undefined;
				return role ? classifyWindow(db, role, window, profile, context) : Promise.resolve(null);
			})
		);
		for (const labels of batch) {
			if (labels === null) return null;
			for (const l of labels) found.add(l);
		}
	}
	return [...found];
}

async function classifyWindow(
	db: Db,
	role: { provider_id: string; model_id: string },
	input: string,
	profile: ClassifyProfile,
	context: ClassifyContext | undefined
): Promise<string[] | null> {
	const startedAt = Date.now();
	const logged = context
		? createProxyRequest(db, {
				userId: context.userId,
				source: context.source ?? 'chat',
				conversationId: context.conversationId ?? null,
				runId: context.runId ?? null,
				messageId: context.messageId ?? null,
				purpose: 'privacy',
				endpoint: 'decisions',
				requestedModel: role.model_id,
				stream: false
			})
		: null;
	const finish = (status: 'complete' | 'failed', httpStatus: number | null, error?: string) => {
		if (!logged) return;
		finalizeProxyRequest(db, logged.id, {
			status,
			httpStatus,
			latencyMs: Date.now() - startedAt,
			providerId: role.provider_id,
			modelId: role.model_id,
			error: error ?? null
		});
	};
	let httpStatus: number | null = null;
	const questions = profile.questions;
	const request: DecisionsRequest = {
		model: role.model_id,
		input,
		questions: questions.map((q) => ({
			type: 'predicate' as const,
			name: q.name,
			instructions: q.instructions
		}))
	};
	try {
		// Private from the start: the text never goes to an untrusted target, fallbacks included.
		// The exact configured model: its name alone could resolve on another provider.
		const res = await forwardDecisions(
			request,
			{ tainted: true, reason: 'classification' },
			{ providerId: role.provider_id, modelId: role.model_id }
		);
		httpStatus = res.status;
		if (!res.ok) throw new Error(`Decisions call failed with ${res.status}`);
		const body = (await res.json()) as { answers?: unknown };
		if (!Array.isArray(body.answers)) throw new Error('Decisions reply has no answers');
		const answers = new Map(
			body.answers
				.filter((a): a is Record<string, unknown> => typeof a === 'object' && a !== null)
				.map((a) => [a.name, verdictOf(a, profile.threshold)])
		);
		// Every question needs a readable answer: a partial or odd reply is a
		// failed check, never "nothing sensitive".
		const unread = questions.filter((q) => typeof answers.get(q.name) !== 'boolean');
		if (unread.length > 0) {
			throw new Error(`Decisions reply has no verdict for ${unread.map((q) => q.name).join(', ')}`);
		}
		finish('complete', httpStatus);
		return questions.filter((q) => answers.get(q.name) === true).map((q) => q.label);
	} catch (e) {
		const message = e instanceof Error ? e.message : String(e);
		log.warn('Privacy classification failed', { error: message });
		const status = e instanceof DecisionsError ? e.status : httpStatus;
		finish('failed', status, message);
		return null;
	}
}

/** The note a concept marked private automatically carries, e.g. "health, money". */
export function privateReasonFor(labels: string[]): string {
	return `Marked private automatically: looks like ${labels.join(', ')}`;
}

/** The suggestion an automatically marked note gets when it no longer looks personal. */
export const PRIVATE_REVIEW_NOTE =
	'No personal details found any more: it may not need to be private';

/** The privacy fields to write for a note, as `writeConcept` takes them. */
export interface PrivacyUpdate {
	private?: true;
	privateReason?: string;
	/** A string flags the note for review; null clears an earlier flag. */
	privateReview?: string | null;
}

/** The privacy fields of a note, as far as the check cares. */
type CurrentPrivacy = { private?: boolean; privateReason?: string; privateReview?: string };

/**
 * What a check that found `labels` means for a note whose privacy is
 * `current` (null for a new one), or null to leave it as it is:
 * - public note with personal details: private, with the reason;
 * - note marked private automatically: a fresh reason if it still has them,
 *   else a review flag. It stays private: only a person makes a note public;
 * - note a person (or a private chat) made private: never touched.
 */
export function reviewUpdate(
	current: CurrentPrivacy | null,
	labels: string[]
): PrivacyUpdate | null {
	const auto = current?.private === true && Boolean(current.privateReason);
	if (current?.private && !auto) return null;
	if (labels.length > 0) {
		const reason = privateReasonFor(labels);
		if (auto && current?.privateReason === reason && !current.privateReview) return null;
		return { private: true, privateReason: reason, privateReview: null };
	}
	if (auto) return current?.privateReview ? null : { privateReview: PRIVATE_REVIEW_NOTE };
	return null;
}
