/**
 * JSON compaction eval: does a small model read a tool result as well once it
 * is re-encoded to save context? The same records go out as
 *
 *   pretty    pretty-printed JSON, as many MCP servers return it (baseline)
 *   minified  minified, empty fields (null, "", [], {}) dropped
 *   columnar  minified, then keys written once ("columns" + "rows") and
 *             constant fields hoisted into "same_for_all"; missing fields are null
 *
 * and the model answers questions with exact answers. Calls the model directly
 * over its OpenAI-compatible API; no database needed.
 *
 *   EVAL_API_KEY=... EVAL_MODEL=qwen4-35b-a3b-ud-iq4_xs \
 *     pnpm exec vitest run --config vitest.eval.config.ts src/lib/server/agents/jsonShrink.eval.ts
 *
 * EVAL_BASE_URL   OpenAI-compatible base URL (default: local Strata, port 8080)
 * EVAL_API_KEY    API key for that endpoint, if it needs one
 * EVAL_MODEL      model id (required)
 * EVAL_RUNS       datasets to run, each with its own seed (default 1)
 * EVAL_FORMATS    comma-separated subset of "pretty,minified,columnar"
 * EVAL_OUT        where to write the JSON results (default: the OS temp dir)
 */
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { generateText } from 'ai';
import { writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { dropEmpty, toColumnar, type Json } from './shrinkJson.js';

type Row = Record<string, Json>;

// The production encoders (shrinkJson), so this checks what the app sends.
const FORMATS = {
	pretty: (data: Row[]) => JSON.stringify(data, null, 2),
	minified: (data: Row[]) => JSON.stringify(dropEmpty(data)),
	columnar: (data: Row[]) => JSON.stringify(toColumnar(dropEmpty(data)))
} satisfies Record<string, (data: Row[]) => string>;
type Format = keyof typeof FORMATS;

// --- Data: deterministic issue list, like a GitHub MCP search result ---

function rng(seed: number) {
	return () => {
		seed = (seed * 1664525 + 1013904223) % 2 ** 32;
		return seed / 2 ** 32;
	};
}

const WORDS = [
	'login',
	'cache',
	'sidebar',
	'upload',
	'export',
	'timeout',
	'dark mode',
	'search',
	'webhook',
	'pagination',
	'avatar',
	'billing',
	'locale',
	'scheduler',
	'markdown',
	'push'
];
const VERBS = ['fails on', 'is slow for', 'breaks', 'crashes with', 'ignores', 'duplicates'];
const PEOPLE = ['alice', 'bob', 'carol', 'dave', null];
const LABELS = ['bug', 'enhancement', 'ui', 'backend', 'docs'];

function makeIssues(n: number, seed: number): Row[] {
	const r = rng(seed);
	const pick = <T>(xs: T[]) => xs[Math.floor(r() * xs.length)];
	const issues: Row[] = [];
	for (let i = 1; i <= n; i++) {
		const labels = LABELS.filter(() => r() < 0.3);
		issues.push({
			number: 100 + i,
			title: `${pick(WORDS)} ${pick(VERBS)} ${pick(WORDS)}`,
			state: r() < 0.6 ? 'open' : 'closed',
			repository: 'acme/web',
			labels,
			assignee: pick(PEOPLE),
			milestone: null,
			comments: Math.floor(r() * 30),
			created_at: `2026-${String(1 + Math.floor(r() * 11)).padStart(2, '0')}-${String(1 + Math.floor(r() * 28)).padStart(2, '0')}T10:00:00Z`,
			url: `https://github.com/acme/web/issues/${100 + i}`,
			body: ''
		});
	}
	// Fixed points the questions rely on, placed differently per seed.
	const at = (k: number) => issues[(seed * 7 + k * 11) % n];
	at(0).comments = 57; // unambiguous maximum
	at(1).assignee = null;
	at(2).assignee = 'carol';
	return issues;
}

// --- Questions with exact answers computed from the data ---

interface Question {
	id: string;
	prompt: string;
	answer: string | number | string[] | number[];
}

const sortNums = (xs: number[]) => [...xs].sort((a, b) => a - b);

/** Questions for one dataset; the asked-about issues move with the seed. */
function buildQuestions(issues: Row[], seed: number): Question[] {
	const byNumber = (num: number) => issues.find((i) => i.number === num)!;
	const nth = (k: number) => issues[(seed * 13 + k * 5) % issues.length].number as number;
	const ISSUES = issues;
	return [
		{
			id: 'lookup-title',
			prompt: `What is the exact title of issue ${nth(1)}?`,
			answer: byNumber(nth(1)).title as string
		},
		{
			id: 'lookup-state',
			prompt: `Is issue ${nth(2)} open or closed? Answer "open" or "closed".`,
			answer: byNumber(nth(2)).state as string
		},
		{
			id: 'constant-field',
			prompt: `Which repository is issue ${nth(3)} in? Answer as owner/name.`,
			answer: 'acme/web'
		},
		{
			id: 'missing-assignee',
			prompt:
				'Who is assigned to issue ' +
				ISSUES.find((i) => i.assignee === null)!.number +
				'? Answer with the username, or "nobody" if it is unassigned.',
			answer: 'nobody'
		},
		{
			id: 'present-assignee',
			prompt:
				'Who is assigned to issue ' +
				ISSUES.find((i) => i.assignee === 'carol')!.number +
				'? Answer with the username, or "nobody" if it is unassigned.',
			answer: 'carol'
		},
		{
			id: 'max-comments',
			prompt: 'Which issue has the most comments? Answer with its number.',
			answer: ISSUES.find((i) => i.comments === 57)!.number as number
		},
		{
			id: 'filter-two-fields',
			prompt: 'List the numbers of all issues assigned to alice that are labeled "bug".',
			answer: sortNums(
				ISSUES.filter((i) => i.assignee === 'alice' && (i.labels as string[]).includes('bug')).map(
					(i) => i.number as number
				)
			)
		},
		{
			id: 'filter-no-labels',
			prompt: 'List the numbers of all issues that have no labels at all.',
			answer: sortNums(
				ISSUES.filter((i) => (i.labels as string[]).length === 0).map((i) => i.number as number)
			)
		},
		{
			id: 'count-open',
			prompt: 'How many of these issues are open? Answer with a number.',
			answer: ISSUES.filter((i) => i.state === 'open').length
		},
		{
			id: 'reverse-lookup',
			prompt: `Which issue has the title "${byNumber(nth(4)).title}"? Answer with its number. If several do, list all of them.`,
			answer: sortNums(
				ISSUES.filter((i) => i.title === byNumber(nth(4)).title).map((i) => i.number as number)
			)
		}
	];
}

// --- Grading ---

function extractAnswer(text: string): unknown {
	const visible = text.replace(/<think>[\s\S]*?<\/think>/g, '');
	const matches = [...visible.matchAll(/\{[^{}]*"answer"[\s\S]*?\}/g)];
	for (const m of matches.reverse()) {
		try {
			return (JSON.parse(m[0]) as { answer: unknown }).answer;
		} catch {
			// try an earlier one
		}
	}
	return undefined;
}

function normalize(v: unknown): string {
	if (Array.isArray(v)) {
		const xs = v.map((x) => (typeof x === 'string' && /^\d+$/.test(x.trim()) ? Number(x) : x));
		return JSON.stringify(
			xs.every((x) => typeof x === 'number') ? sortNums(xs as number[]) : xs.map(normalize)
		);
	}
	if (typeof v === 'number') return String(v);
	if (typeof v === 'string') {
		const s = v.trim().toLowerCase().replace(/^#/, '');
		return /^\d+$/.test(s) ? s : s.replace(/^"|"$/g, '');
	}
	return JSON.stringify(v);
}

function correct(q: Question, got: unknown): boolean {
	const want = Array.isArray(q.answer) && q.answer.length === 1 ? q.answer[0] : q.answer;
	const g = Array.isArray(got) && got.length === 1 ? got[0] : got;
	return normalize(g) === normalize(want);
}

// --- Run ---

interface Result {
	question: string;
	format: Format;
	run: number;
	ok: boolean;
	got: unknown;
	want: unknown;
	ms: number;
	inputTokens?: number;
	error?: string;
}

const SYSTEM =
	'You answer questions about a tool result. Use only the data in the tool result. ' +
	'End your reply with a JSON object on its own line: {"answer": <value>}. ' +
	'Use a number for numbers and an array for lists.';

describe('JSON compaction: model comprehension', () => {
	it('answers as well from compact encodings', async () => {
		const modelId = process.env.EVAL_MODEL;
		if (!modelId) throw new Error('Set EVAL_MODEL to the id of the model to evaluate');
		const baseURL = process.env.EVAL_BASE_URL ?? 'http://127.0.0.1:8080/v1';
		const runs = Number(process.env.EVAL_RUNS ?? 1);
		const formats = (process.env.EVAL_FORMATS?.split(',') ?? Object.keys(FORMATS)) as Format[];
		const model = createOpenAICompatible({
			name: 'eval',
			baseURL,
			apiKey: process.env.EVAL_API_KEY
		}).chatModel(modelId);

		// Each run gets its own dataset, so runs at temperature 0 are not repeats.
		const datasets = Array.from({ length: runs }, (_, k) => {
			const issues = makeIssues(40, 42 + k);
			return { issues, questions: buildQuestions(issues, 42 + k) };
		});
		const sizes = Object.fromEntries(
			formats.map((f) => [f, FORMATS[f](datasets[0].issues).length])
		) as Record<Format, number>;
		console.log('chars per format', sizes);

		const results: Result[] = [];
		for (let run = 1; run <= runs; run++) {
			const { issues: ISSUES, questions } = datasets[run - 1];
			for (const q of questions) {
				for (const format of formats) {
					const started = Date.now();
					try {
						const res = await generateText({
							model,
							system: SYSTEM,
							prompt: `Tool result from search_issues:\n${FORMATS[format](ISSUES)}\n\nQuestion: ${q.prompt}`,
							temperature: 0,
							maxOutputTokens: 4096
						});
						const got = extractAnswer(res.text);
						const ok = correct(q, got);
						results.push({
							question: q.id,
							format,
							run,
							ok,
							got,
							want: q.answer,
							ms: Date.now() - started,
							inputTokens: res.usage.inputTokens
						});
						console.log(
							`${ok ? 'PASS' : 'FAIL'} ${format.padEnd(8)} ${q.id}`,
							ok ? '' : { got, want: q.answer }
						);
					} catch (err) {
						results.push({
							question: q.id,
							format,
							run,
							ok: false,
							got: undefined,
							want: q.answer,
							ms: Date.now() - started,
							error: (err as Error).message
						});
						console.log(`ERR  ${format.padEnd(8)} ${q.id}`, (err as Error).message);
					}
				}
			}
		}

		const summary = formats.map((format) => {
			const rs = results.filter((r) => r.format === format);
			const tokens = rs.find((r) => r.inputTokens)?.inputTokens;
			return {
				format,
				correct: `${rs.filter((r) => r.ok).length}/${rs.length}`,
				chars: sizes[format],
				inputTokens: tokens,
				avgSeconds: +(rs.reduce((s, r) => s + r.ms, 0) / rs.length / 1000).toFixed(1)
			};
		});
		console.table(summary);
		const perQuestion = datasets[0].questions.map((q) => ({
			question: q.id,
			...Object.fromEntries(
				formats.map((f) => [
					f,
					`${results.filter((r) => r.question === q.id && r.format === f && r.ok).length}/${runs}`
				])
			)
		}));
		console.table(perQuestion);

		const out =
			process.env.EVAL_OUT ?? path.join(os.tmpdir(), `json-shrink-eval-${Date.now()}.json`);
		await writeFile(out, JSON.stringify({ modelId, baseURL, sizes, summary, results }, null, 2));
		console.log('results written to', out);

		expect(results.length).toBe(runs * datasets[0].questions.length * formats.length);
	});
});
