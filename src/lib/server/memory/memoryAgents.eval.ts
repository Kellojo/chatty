/**
 * Memory agents eval: runs the real built-in extraction and cleanup agents
 * (real prompts, tools and limits) on made-up chats and a made-up messy bundle,
 * then scores the resulting bundle: how many notes, which expected facts it
 * still holds, and which noise slipped in (memoryAgents.fixtures.ts).
 *
 *   EVAL_MODEL=qwen/qwen3.8-27b pnpm eval:tools src/lib/server/memory/memoryAgents.eval.ts
 *
 * EVAL_MODEL     model id the memory agents run on (required)
 * EVAL_CASES     comma-separated subset of "extract,holdout,cleanup" (default all);
 *                holdout is a second user with other subjects, never used to tune the prompts
 * EVAL_OUT       directory for the report and the final bundles (default: OS temp dir)
 *
 * Works on a copy of the app's database (DATABASE_PATH from .env), for its
 * providers and models, and a temporary memory directory; the real data is
 * never written. Each case runs as its own fresh user.
 */
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import {
	CHAT_BATCHES,
	EXPECTED_FACTS,
	HOLDOUT_BATCHES,
	HOLDOUT_FACTS,
	HOLDOUT_NOISE,
	MESSY_BUNDLE,
	NOISE,
	type ExpectedFact,
	type FixtureChat,
	type Noise
} from './memoryAgents.fixtures.js';

const MODEL = process.env.EVAL_MODEL;
const CASES = (process.env.EVAL_CASES ?? 'extract,holdout,cleanup').split(',').map((s) => s.trim());
const sourceDb = process.env.DATABASE_PATH ?? './data/ai-chat.db';

const outDir = process.env.EVAL_OUT ?? os.tmpdir();
await mkdir(outDir, { recursive: true });
const workDir = await mkdtemp(path.join(outDir, 'memory-eval-'));
// Before any app module reads its config.
{
	const src = new Database(sourceDb, { readonly: true });
	await src.backup(path.join(workDir, 'app.db'));
	src.close();
	// The key the providers' API keys are encrypted with (crypto.ts).
	await copyFile(path.join(path.dirname(sourceDb), '.secret'), path.join(workDir, '.secret'));
}
process.env.DATABASE_PATH = path.join(workDir, 'app.db');
process.env.MEMORY_VOLUME = path.join(workDir, 'memory');

const { getDb } = await import('../db/index.js');
const { createConversation } = await import('../db/repo/conversations.js');
const { createMessage } = await import('../db/repo/messages.js');
const { findEnabledModelByModelId } = await import('../db/repo/models.js');
const { getAgentRun } = await import('../db/repo/agent-runs.js');
const { seedBuiltinAgent, seedMemoryCleanupAgent, MEMORY_EXTRACTION_AGENT, MEMORY_CLEANUP_AGENT } =
	await import('../agents/builtin.js');
const { startAgentRun } = await import('../agents/runner.js');
const { listConceptPaths, readConcept, writeConcept } = await import('./bundle.js');
const { isPersonalPath } = await import('./paths.js');

interface ToolCall {
	tool: string;
	input: string;
	output: string;
}

interface RunLog {
	agent: string;
	status: string;
	error: string | null;
	ms: number;
	calls: ToolCall[];
}

/** What a case's final bundle holds, and the bar it must clear. */
interface Expectations {
	facts: ExpectedFact[];
	noise: Noise[];
	maxNotes: number;
}

interface CaseResult {
	id: string;
	expected: Expectations;
	notes: { path: string; title: string; chars: number; private: boolean }[];
	recall: { found: string[]; missing: string[] };
	noise: string[];
	runs: RunLog[];
	bundle: string;
}

function setup() {
	const db = getDb();
	seedBuiltinAgent(db);
	seedMemoryCleanupAgent(db);
	const model = findEnabledModelByModelId(db, MODEL!);
	if (!model) throw new Error(`Model ${MODEL} not found or not enabled`);
	db.prepare('UPDATE agents SET provider_id = ?, model_id = ? WHERE user_id IS NULL').run(
		model.provider_id,
		model.model_id
	);
	const agentId = (name: string) =>
		(
			db.prepare('SELECT id FROM agents WHERE name = ? AND user_id IS NULL').get(name) as {
				id: string;
			}
		).id;
	return {
		db,
		extraction: agentId(MEMORY_EXTRACTION_AGENT),
		cleanup: agentId(MEMORY_CLEANUP_AGENT)
	};
}

function createUser(db: ReturnType<typeof getDb>): string {
	const id = `eval-${randomUUID()}`;
	const now = new Date().toISOString();
	db.prepare(
		'INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt, role) VALUES (?, ?, ?, 1, ?, ?, ?)'
	).run(id, 'Eval user', `${id}@example.test`, now, now, 'user');
	return id;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** The tool calls of every conversation the run produced (its own and its subagents'). */
function toolCalls(db: ReturnType<typeof getDb>, conversationId: string): ToolCall[] {
	const ids = [
		conversationId,
		...(
			db.prepare('SELECT id FROM conversations WHERE subagent_of = ?').all(conversationId) as {
				id: string;
			}[]
		).map((r) => r.id)
	];
	const calls: ToolCall[] = [];
	for (const id of ids) {
		const rows = db
			.prepare(
				"SELECT parts FROM messages WHERE conversation_id = ? AND role = 'assistant' ORDER BY created_at"
			)
			.all(id) as { parts: string }[];
		for (const row of rows) {
			for (const part of JSON.parse(row.parts) as Record<string, unknown>[]) {
				const type = String(part.type ?? '');
				if (!type.startsWith('tool-') && type !== 'dynamic-tool') continue;
				const tool = type === 'dynamic-tool' ? String(part.toolName) : type.slice(5);
				calls.push({
					tool: id === conversationId ? tool : `sub:${tool}`,
					input: clip(JSON.stringify(part.input ?? null), 400),
					output: clip(JSON.stringify(part.output ?? part.errorText ?? null), 300)
				});
			}
		}
	}
	return calls;
}

async function run(
	db: ReturnType<typeof getDb>,
	agentId: string,
	agent: string,
	userId: string
): Promise<RunLog> {
	const started = Date.now();
	let { run, done } = await startAgentRun({ agentId, userId, trigger: 'event' }, db);
	// LM Studio can unload the model mid-eval (another client, a TTL): retry once.
	if (/model|engine/i.test((await done).error ?? '')) {
		({ run, done } = await startAgentRun({ agentId, userId, trigger: 'event' }, db));
		await done;
	}
	// A memory agent's run has a public and, on a trusted model, a private pass.
	const rows = db
		.prepare(
			'SELECT id, conversation_id FROM agent_runs WHERE agent_id = ? AND user_id = ? AND started_at >= ?'
		)
		.all(agentId, userId, run.started_at) as { id: string; conversation_id: string }[];
	const finished = getAgentRun(db, run.id)!;
	return {
		agent,
		status: finished.status,
		error: finished.error ?? null,
		ms: Date.now() - started,
		calls: rows.flatMap((r) => toolCalls(db, r.conversation_id))
	};
}

async function score(
	id: string,
	expected: Expectations,
	userId: string,
	runs: RunLog[]
): Promise<CaseResult> {
	const notes: CaseResult['notes'] = [];
	const texts: string[] = [];
	for (const p of await listConceptPaths('user', userId)) {
		const c = await readConcept('user', userId, p);
		if (!c) continue;
		const fm = c.frontmatter;
		const text = [
			`## ${p}`,
			`title: ${fm.title}`,
			`description: ${fm.description ?? ''}`,
			`tags: ${(fm.tags ?? []).join(', ')}`,
			'',
			c.body
		].join('\n');
		notes.push({ path: p, title: fm.title, chars: c.body.length, private: fm.private === true });
		texts.push(text);
	}
	const bundle = texts.join('\n\n');
	const found = expected.facts.filter((f) => f.all.every((re) => re.test(bundle))).map((f) => f.id);
	return {
		id,
		expected,
		notes,
		recall: { found, missing: expected.facts.map((f) => f.id).filter((f) => !found.includes(f)) },
		noise: expected.noise.filter((n) => n.pattern.test(bundle)).map((n) => n.id),
		runs,
		bundle
	};
}

/** The bar every case must clear: few notes, (nearly) every fact, no noise, no failed run. */
function check(result: CaseResult): void {
	const { expected } = result;
	expect.soft(result.notes.length, 'notes').toBeLessThanOrEqual(expected.maxNotes);
	expect
		.soft(result.recall.missing.length, `missing facts: ${result.recall.missing.join(', ')}`)
		.toBeLessThanOrEqual(1);
	expect.soft(result.noise, 'noise').toEqual([]);
	// Personal details belong in user/ and people/; anywhere else a private
	// note is hidden from the public pass, which then starts a duplicate.
	expect
		.soft(
			result.notes.filter((n) => n.private && !isPersonalPath(n.path)).map((n) => n.path),
			'private notes outside user/ and people/'
		)
		.toEqual([]);
	// Chats only get user/preferences.md: the older preferences/ folder must be folded into it.
	expect
		.soft(
			result.notes.filter((n) => n.path.startsWith('preferences/')).map((n) => n.path),
			'notes left under preferences/'
		)
		.toEqual([]);
	expect
		.soft(
			result.runs.filter((r) => r.status !== 'success').map((r) => r.agent),
			'failed runs'
		)
		.toEqual([]);
}

async function report(result: CaseResult): Promise<void> {
	const total = result.expected.facts.length;
	const lines = [
		`# Memory eval: ${result.id} (model ${MODEL})`,
		'',
		`Notes: ${result.notes.length} (max ${result.expected.maxNotes})`,
		`Recall: ${result.recall.found.length}/${total}; missing: ${result.recall.missing.join(', ') || 'none'}`,
		`Noise: ${result.noise.join(', ') || 'none'}`,
		'',
		'## Runs',
		...result.runs.map(
			(r) =>
				`- ${r.agent}: ${r.status} in ${Math.round(r.ms / 1000)}s, ${r.calls.length} tool calls${r.error ? `, error: ${r.error}` : ''}`
		),
		'',
		'## Notes',
		...result.notes.map(
			(n) => `- ${n.path} — ${n.title} (${n.chars} chars${n.private ? ', private' : ''})`
		),
		'',
		'## Bundle',
		'',
		result.bundle,
		'',
		'## Tool calls',
		...result.runs.flatMap((r, i) => [
			'',
			`### Run ${i + 1}: ${r.agent}`,
			...r.calls.flatMap((c) => [`- ${c.tool} ${c.input}`, `  → ${c.output}`])
		])
	];
	const file = path.join(outDir, `memory-eval-${result.id}.md`);
	await writeFile(file, lines.join('\n'));
	await writeFile(
		path.join(outDir, `memory-eval-${result.id}.json`),
		JSON.stringify({ ...result, expected: undefined, bundle: undefined }, null, 2)
	);
	console.log(
		`[${result.id}] notes=${result.notes.length} recall=${result.recall.found.length}/${total} noise=${result.noise.length} → ${file}`
	);
}

describe.skipIf(!MODEL)('memory agents', () => {
	const ctx = MODEL ? setup() : null!;

	/** Extraction after every batch of chats, as the app's trigger does, plus cleanup. */
	async function extractCase(id: string, batches: FixtureChat[][], expected: Expectations) {
		const { db } = ctx;
		const userId = createUser(db);
		const runs: RunLog[] = [];
		for (const [i, batch] of batches.entries()) {
			for (const chat of batch) {
				const conv = createConversation(db, userId, { title: chat.title, private: false });
				for (const [role, text] of chat.turns) {
					createMessage(db, { conversationId: conv.id, role, parts: [{ type: 'text', text }] });
				}
			}
			runs.push(await run(db, ctx.extraction, `extraction ${i + 1}`, userId));
			// Cleanup runs on every 5th memory change: after the second batch
			// and at the end is about what a busy week sees.
			if (i === 1 || i === batches.length - 1) {
				runs.push(await run(db, ctx.cleanup, `cleanup after batch ${i + 1}`, userId));
			}
		}
		const result = await score(id, expected, userId, runs);
		await report(result);
		check(result);
	}

	it.runIf(CASES.includes('extract'))('extracts a compact bundle from many chats', () =>
		extractCase('extract', CHAT_BATCHES, { facts: EXPECTED_FACTS, noise: NOISE, maxNotes: 7 })
	);

	it.runIf(CASES.includes('holdout'))('extracts a compact bundle for a held-out user', () =>
		extractCase('holdout', HOLDOUT_BATCHES, {
			facts: HOLDOUT_FACTS,
			noise: HOLDOUT_NOISE,
			maxNotes: 6
		})
	);

	it.runIf(CASES.includes('cleanup'))('consolidates a messy bundle', async () => {
		const { db } = ctx;
		const userId = createUser(db);
		for (const note of MESSY_BUNDLE) {
			await writeConcept(
				db,
				'user',
				userId,
				note.path,
				{
					frontmatter: {
						title: note.title,
						type: note.type,
						description: note.description,
						tags: note.tags
					},
					body: note.body
				},
				{ author: 'eval', userId }
			);
		}
		const runs = [await run(db, ctx.cleanup, 'cleanup', userId)];
		const result = await score(
			'cleanup',
			{ facts: EXPECTED_FACTS, noise: NOISE, maxNotes: 7 },
			userId,
			runs
		);
		await report(result);
		check(result);
	});
});
