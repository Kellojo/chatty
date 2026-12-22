import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { commands, page as browserPage } from 'vitest/browser';
import { setMode } from 'mode-watcher';
import '../../../../routes/layout.css';
import CodingSubagentPage from '../../../../routes/(app)/chat/[id]/subagent/+page.svelte';
import Harness from './SubagentCardHarness.svelte';

// Screenshots of a coding task's subagents: their rows and card in the chat, and their own chat.
// Run with VITE_CODING_SUBAGENT_SHOTS=<dir> (and VITE_CODING_SUBAGENT_ROUND=r<N>).
const SHOTS = import.meta.env.VITE_CODING_SUBAGENT_SHOTS as string | undefined;
const ROUND = (import.meta.env.VITE_CODING_SUBAGENT_ROUND as string | undefined) ?? 'r1';

vi.mock('stick-to-bottom-svelte', () => ({
	StickToBottom: class {
		isAtBottom = true;
		isNearBottom = true;
		escapedFromLock = false;
		scrollTop = 0;
		targetScrollTop = 0;
		scrollToBottom() {
			return Promise.resolve(true);
		}
		stopScroll() {}
	}
}));

const NOW = Date.now();
const s = (seconds: number) => NOW - seconds * 1000;
const PROMPT =
	'Search src/lib for exported functions nobody imports. Ignore specs. List each with its file path and say whether it is safe to delete.';
const REPORT = [
	'Found **2 unused exports** in `src/lib`:',
	'',
	'- `formatBytes` in `src/lib/formats.ts`: safe to delete',
	'- `slugify` in `src/lib/text.ts`: only its spec imports it',
	'',
	'Everything else is used at least once.'
].join('\n');

const tool = (id: string, toolName: string, input: unknown, output?: unknown) => ({
	type: 'dynamic-tool',
	toolName,
	toolCallId: id,
	state: output ? 'output-available' : 'input-available',
	input,
	...(output ? { output } : {})
});
const LATER = { note: 'Output not loaded' };
const STEPS = [
	{ type: 'text', text: "I'll list the exports first, then look for imports of each." },
	tool('s1', 'run_command', { command: 'rg -n "^export (async )?function" src/lib' }, LATER),
	tool('s2', 'Read', { file_path: 'src/lib/formats.ts' }, LATER),
	tool('s3', 'Read', { file_path: 'src/lib/text.ts' }, LATER),
	tool('s4', 'Grep', { pattern: 'formatBytes|slugify', path: 'src' }, LATER)
];

const subagent = (id: string, description: string, input: object, output?: string) =>
	tool(
		id,
		'subagent',
		{ description, prompt: PROMPT, provider: 'claudeAgent', activeAt: s(4), ...input },
		output
	);
const EXPORTS = subagent('exports', 'Find unused exports', {
	running: true,
	startedAt: s(94),
	progress: 'Running rg -n "formatBytes|slugify" src'
});
const TESTS = subagent(
	'tests',
	'Check which specs are slow',
	{ running: false, startedAt: s(120), completedAt: s(31) },
	'`chat/service.spec.ts` takes 41s of the 70s total. Nearly all of it is one migration that runs before every test.'
);
const chat = (...parts: unknown[]) => [
	{
		id: 'u1',
		role: 'user',
		parts: [{ type: 'text', text: 'Clean up src/lib. Use subagents for the research.' }]
	},
	{
		id: 'a1',
		role: 'assistant',
		parts: [
			...parts,
			{ type: 'text', text: 'Two subagents are looking into it. I start on the obvious leftovers.' }
		]
	}
];

const message = (id: string, role: string, parts: unknown[], createdAt: number) => ({
	id,
	conversationId: 'chat-1',
	role,
	parts,
	status: 'complete',
	error: null,
	usage: null,
	createdAt
});
const transcript = (status: string, parts: unknown[]) => ({
	data: {
		subagent: {
			id: 'exports',
			description: 'Find unused exports',
			parentId: 'chat-1',
			parentTitle: 'Clean up src/lib',
			parentIsChat: true,
			status,
			startedAt: s(94),
			endedAt: status === 'running' ? null : s(5),
			error: null,
			progress: null
		},
		messages: [
			message('m1', 'user', [{ type: 'text', text: PROMPT }], s(94)),
			message('m2', 'assistant', parts, s(94))
		],
		timeFormat: 'auto'
	}
});
const DONE = transcript('completed', [...STEPS, { type: 'text', text: REPORT }]);
const RUNNING = transcript('running', [
	...STEPS,
	tool('s5', 'run_command', { command: 'rg -n "formatBytes|slugify" src' })
]);

const OUTPUT = [
	'src/lib/formats.ts:12:export function formatBytes(bytes: number): string {',
	'src/lib/formats.ts:31:export function formatElapsed(ms: number): string {',
	'src/lib/text.ts:4:export function slugify(text: string): string {'
].join('\n');

type Shot = {
	name: string;
	light?: boolean;
	phone?: boolean;
	page?: ReturnType<typeof transcript>;
	/** Buttons clicked in order, by the text they contain. */
	clicks?: string[];
	offline?: boolean;
	gone?: boolean;
	wait?: number;
};
const STATES: Shot[] = [
	{ name: 'chat-dark' },
	{ name: 'chat-rows-open-light', light: true, clicks: ['Find unused', 'Check which specs'] },
	{ name: 'chat-phone-open-dark', phone: true, clicks: ['Find unused'] },
	{ name: 'transcript-running-dark', page: RUNNING },
	{
		name: 'transcript-output-light',
		light: true,
		page: DONE,
		clicks: ['read 2 files', 'rg -n']
	},
	{ name: 'transcript-done-phone-dark', phone: true, page: DONE },
	{
		name: 'transcript-output-failed-dark',
		page: DONE,
		offline: true,
		clicks: ['read 2 files', 'rg -n']
	},
	{ name: 'transcript-unreachable-light', light: true, page: RUNNING, offline: true, wait: 9000 },
	{ name: 'transcript-gone-phone-dark', phone: true, page: RUNNING, gone: true, wait: 4000 }
];

afterEach(() => {
	vi.unstubAllGlobals();
	document.documentElement.classList.remove('dark');
	setMode('light');
});

describe.skipIf(!SHOTS)('Coding subagent screenshots', () => {
	for (const shot of STATES) {
		it(shot.name, { timeout: 40_000 }, async () => {
			const width = shot.phone ? 390 : 1280;
			const height = shot.phone ? 844 : 800;
			vi.stubGlobal(
				'fetch',
				vi.fn(async (url: string) =>
					shot.gone
						? Response.json({ message: 'Subagent not found' }, { status: 404 })
						: shot.offline
							? Response.json({ message: 'Server unreachable' }, { status: 502 })
							: String(url).includes('/output')
								? Response.json({ output: OUTPUT })
								: Response.json(shot.page?.data ?? {})
				)
			);
			if (!shot.light) {
				document.documentElement.classList.add('dark');
				setMode('dark');
			}
			document.body.style.margin = '0';
			document.body.style.background = 'var(--background)';
			const frame = window.frameElement as HTMLElement | null;
			const host = frame?.parentElement;
			if (host) {
				host.style.transform = 'none';
				host.setAttribute('data-scale', '1');
			}
			if (frame) {
				frame.style.cssText = `position:fixed;top:0;left:0;z-index:2147483647;width:${width}px;height:${height}px;border:0;`;
			}
			await browserPage.viewport(width, height);
			const { container } = shot.page
				? render(CodingSubagentPage, shot.page as never)
				: render(Harness, { streaming: true, height, messages: chat(EXPORTS, TESTS) } as never);
			if (shot.page) {
				container.style.cssText = `display:flex;flex-direction:column;height:${height}px`;
			}
			await new Promise((r) => setTimeout(r, 600));
			for (const text of shot.clicks ?? []) {
				const button = [...container.querySelectorAll('button')].find((b) =>
					b.textContent?.includes(text)
				);
				expect(button, text).toBeDefined();
				button!.click();
				await new Promise((r) => setTimeout(r, 300));
			}
			(document.activeElement as HTMLElement | null)?.blur();
			await new Promise((r) => setTimeout(r, shot.wait ?? 900));
			// What it says, to check a shot without opening it.
			await commands.writeFile(
				`${SHOTS}/${ROUND}-${shot.name}.txt`,
				container.innerText.replace(/\s+/g, ' ') +
					[...container.querySelectorAll('[role=group] p.tabular-nums')]
						.map((p) => ` [card status ${p.clientHeight}px]`)
						.join('')
			);
			expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
			await browserPage.screenshot({ path: `${SHOTS}/${ROUND}-${shot.name}.png`, scale: 'css' });
		});
	}
});
