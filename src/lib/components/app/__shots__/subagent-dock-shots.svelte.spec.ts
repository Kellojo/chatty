import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page as browserPage } from 'vitest/browser';
import { setMode } from 'mode-watcher';
import '../../../../routes/layout.css';
import Harness from './SubagentDockHarness.svelte';

// Screenshots of the chat's floating subagent icons, for UI review loops.
// Run with VITE_SUBAGENT_DOCK_SHOTS=<dir> (and VITE_SUBAGENT_DOCK_ROUND=r<N>).
const SHOTS = import.meta.env.VITE_SUBAGENT_DOCK_SHOTS as string | undefined;
const ROUND = (import.meta.env.VITE_SUBAGENT_DOCK_ROUND as string | undefined) ?? 'r1';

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
const mcp = (body: unknown, isError = false) => ({
	content: [{ type: 'text', text: JSON.stringify(body) }],
	isError
});

const native = (
	id: string,
	description: string,
	state: string,
	output?: Record<string, unknown>
) => ({
	type: 'dynamic-tool',
	toolName: 'run_subagent',
	toolCallId: id,
	state,
	input: { description, prompt: `${description}. Report back with sources.` },
	...(output ? { output: mcp(output, output.status === 'failed') } : {})
});

const coding = (
	id: string,
	description: string,
	state: string,
	extra: { progress?: string; output?: string; startedAt: number; completedAt?: number }
) => ({
	type: 'dynamic-tool',
	toolName: 'Agent',
	toolCallId: id,
	state,
	input: {
		description,
		prompt: `${description}.`,
		subagent_type: 'general-purpose',
		provider: 'claudeAgent',
		running: state === 'input-available',
		startedAt: extra.startedAt,
		...(extra.completedAt ? { completedAt: extra.completedAt } : {}),
		...(extra.progress ? { progress: extra.progress } : {})
	},
	...(extra.output ? { output: extra.output } : {})
});

const user = (id: string, text: string) => ({
	id,
	role: 'user',
	parts: [{ type: 'text', text }]
});
const assistant = (id: string, parts: unknown[]) => ({ id, role: 'assistant', parts });

const done = (conversationId: string, result: string, took: number) => ({
	status: 'completed',
	result,
	truncated: false,
	error: null,
	conversationId,
	startedAt: NOW - took - 5_000,
	endedAt: NOW - 5_000
});

const CHAT_RUNNING = [
	user('u1', 'Can you research premade cabinet fans that work with Home Assistant? Use subagents.'),
	assistant('a1', [
		{ type: 'text', text: "I'll split this up and research the options in parallel." },
		native('call-live', 'Research premade cabinet fans', 'input-available'),
		native('call-esp', 'Find ESPHome PWM fan controllers', 'input-available'),
		native(
			'call-done',
			'Check AC Infinity Home Assistant support',
			'output-available',
			done(
				'sub-done',
				'**AC Infinity** controllers have a community integration (cloud polling); the UIS fans need the controller.',
				38_000
			)
		)
	])
];

// The reply went on writing after starting its subagents: their rows scroll out of view.
const MORE_TEXT = {
	type: 'text',
	text: Array.from(
		{ length: 9 },
		(_, i) =>
			`**Option ${i + 1}.** A 120 mm PWM fan on the rear panel, controlled by a smart plug or an ESP32 with a temperature sensor, keeps the cabinet a few degrees above room temperature without being audible from the sofa.`
	).join('\n\n')
};

const LONG_REPLY = [
	CHAT_RUNNING[0],
	assistant('a1', [
		...(CHAT_RUNNING[1] as { parts: unknown[] }).parts,
		{
			type: 'text',
			text: Array.from(
				{ length: 9 },
				(_, i) =>
					`**Option ${i + 1}.** A 120 mm PWM fan on the rear panel, controlled by a smart plug or an ESP32 with a temperature sensor, keeps the cabinet a few degrees above room temperature without being audible from the sofa.`
			).join('\n\n')
		}
	])
];

const CODING = [
	user('u1', 'Can you research using a subagent for premade options?'),
	assistant('a1', [
		coding('code-1', 'Research premade cabinet fans', 'input-available', {
			progress: 'Searching for ESPHome PWM fan controller preflashed 4-pin fan',
			startedAt: NOW - 35_000
		}),
		coding('code-2', 'Compare thermostat cabinet fans', 'output-available', {
			output: 'AIRPLATE T-series fans have a built-in thermostat and need no hub.',
			startedAt: NOW - 120_000,
			completedAt: NOW - 20_000
		}),
		{ type: 'text', text: 'Still generating…' }
	]),
	user(
		'u2',
		'Additionally I have two be quiet! Silent Wings 3 fans here, how could they be set up?'
	),
	assistant('a2', [
		{
			type: 'text',
			text: "I've started a subagent to research ready-made cabinet fans that work with Home Assistant, and it's still running. Meanwhile: the Silent Wings 3 are 4-pin PWM fans, so an ESP32 with a 12 V supply can drive both."
		},
		MORE_TEXT
	])
];

const ALL_DONE = [
	CHAT_RUNNING[0],
	assistant('a1', [
		{ type: 'text', text: "I'll split this up and research the options in parallel." },
		native(
			'call-live',
			'Research premade cabinet fans',
			'output-available',
			done(
				'sub-1',
				'## Options\n\n- **AC Infinity Cloudline** with the controller (cloud)\n- **Noctua + Shelly plug**',
				92_000
			)
		),
		native('call-esp', 'Find ESPHome PWM fan controllers', 'output-available', {
			status: 'failed',
			result: null,
			truncated: false,
			error: 'The selected model is not available: provider "lmstudio" is unavailable',
			conversationId: 'sub-2',
			startedAt: NOW - 9_000,
			endedAt: NOW - 5_000
		}),
		native(
			'call-done',
			'Check AC Infinity Home Assistant support',
			'output-available',
			done('sub-done', 'A community integration exists; it polls the cloud.', 38_000)
		),
		{ type: 'text', text: 'Here is what the subagents found: …' }
	])
];

const MANY = [
	CHAT_RUNNING[0],
	assistant('a1', [
		...[
			'Research premade cabinet fans',
			'Find ESPHome PWM fan controllers',
			'Compare Noctua and Arctic 120 mm fans',
			'Check FRITZ!DECT plug automations',
			'Look up Synology disk temperature sensors',
			'Measure cabinet airflow requirements',
			'Price check in German shops',
			'Summarise noise levels at low RPM',
			'Check warranty terms for 24/7 fan use',
			'Find dust filters for 120 mm intakes',
			'Compare PWM hubs with Home Assistant support',
			'Estimate yearly power cost of two fans'
		].map((d, i) =>
			i < 10
				? native(`call-${i}`, d, 'input-available')
				: native(
						`call-${i}`,
						d,
						'output-available',
						done(`sub-${i}`, `Findings for ${d}.`, 20_000 + i * 7_000)
					)
		),
		MORE_TEXT
	])
];

// Each running subagent at its own point, as a real run would be.
const STEPS: Record<string, { ago: number; progress: { steps: number; current: string } }> = {
	'call-0': {
		ago: 64_000,
		progress: { steps: 5, current: 'Fetched: https://www.ac-infinity.com/cloudline-s6/' }
	},
	'call-1': {
		ago: 51_000,
		progress: { steps: 2, current: 'Web search: ESPHome 4-pin PWM fan controller' }
	},
	'call-2': {
		ago: 23_000,
		progress: { steps: 4, current: 'Fetched: https://noctua.at/en/nf-a12x25-pwm' }
	}
};

function stubFetch() {
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string) => {
			const match = /toolCallId=([^&]+)/.exec(String(url));
			const id = match?.[1] ?? '';
			if (id === 'call-esp' || id === 'call-3') return Response.json({ subagent: null });
			if (id.startsWith('call-')) {
				return Response.json({
					subagent: {
						id: 'sub-' + id,
						description: 'x',
						parentId: 'chat-1',
						parentTitle: 'Chat',
						parentIsChat: true,
						status: 'running',
						startedAt: NOW - (STEPS[id]?.ago ?? 42_000),
						endedAt: null,
						error: null,
						progress: STEPS[id]?.progress ?? {
							steps: 3,
							current: 'Fetched: https://geizhals.de/?cat=gehlue12&xf=1958_PWM'
						}
					}
				});
			}
			return Response.json({ subagent: null });
		})
	);
}

afterEach(() => {
	document.documentElement.classList.remove('dark');
	setMode('light');
	vi.unstubAllGlobals();
});

type Shot = {
	name: string;
	messages: unknown[];
	streaming: boolean;
	width?: number;
	light?: boolean;
	queued?: boolean;
	/** The subagents' rows are on screen: nothing should show. */
	none?: boolean;
	/** Focus the first disc, expand "+N more", or click a row in the card. */
	act?: 'focus' | 'more' | 'click';
};

const QUEUED = [
	{
		id: 'q1',
		text: 'Additionally I have two be quiet! Silent Wings 3 fans here, how could they be set up?',
		files: [],
		createdAt: NOW
	}
];

const STATES: Shot[] = [
	{ name: 'rows-in-view-dark', messages: CHAT_RUNNING, streaming: true, none: true },
	{ name: 'away-dark', messages: LONG_REPLY, streaming: true },
	{ name: 'away-light', messages: LONG_REPLY, streaming: true, light: true },
	{ name: 'away-wide-dark', messages: LONG_REPLY, streaming: true, width: 1600 },
	{ name: 'coding-queued-dark', messages: CODING, streaming: false, queued: true },
	{ name: 'many-dark', messages: MANY, streaming: true, width: 1440 },
	{ name: 'many-expanded-dark', messages: MANY, streaming: true, width: 1440, act: 'more' },
	{ name: 'narrow-discs-dark', messages: LONG_REPLY, streaming: true, width: 1100 },
	{ name: 'narrow-list-dark', messages: LONG_REPLY, streaming: true, width: 1100, act: 'focus' },
	{
		name: 'narrow-list-light',
		messages: LONG_REPLY,
		streaming: true,
		width: 1100,
		light: true,
		act: 'focus'
	},
	{ name: 'narrowest-pill-light', messages: LONG_REPLY, streaming: true, width: 980, light: true },
	{ name: 'jump-opens-row-dark', messages: LONG_REPLY, streaming: true, act: 'click' },
	{ name: 'finished-none-dark', messages: ALL_DONE, streaming: false, none: true }
];

describe.skipIf(!SHOTS)('Subagent dock screenshots', () => {
	for (const s of STATES) {
		it(s.name, async () => {
			const width = s.width ?? 1280;
			const height = 800;
			stubFetch();
			if (!s.light) {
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
			const screen = render(Harness, {
				messages: s.messages as never,
				streaming: s.streaming,
				queued: s.queued ? (QUEUED as never) : [],
				height
			});
			const dock = () =>
				screen.container.querySelector<HTMLElement>('[role="group"][aria-label*="working"]');
			// The live lookups land, and the real chat sticks to the bottom while it streams.
			await new Promise((r) => setTimeout(r, 700));
			const scroller = screen.container.querySelector<HTMLElement>('.overflow-y-auto')!;
			scroller.scrollTop = scroller.scrollHeight;
			if (s.none) {
				await new Promise((r) => setTimeout(r, 1200));
				expect(dock()).toBeNull();
			} else {
				await expect.poll(dock, { timeout: 3000 }).not.toBeNull();
			}
			if (s.act === 'focus') {
				const disc = [...dock()!.querySelectorAll<HTMLButtonElement>('button[aria-label]')].find(
					(b) => b.offsetParent !== null
				)!;
				disc.focus({ focusVisible: true } as FocusOptions);
				await expect.poll(() => dock()!.querySelector('[id]')).not.toBeNull();
			} else if (s.act === 'more') {
				dock()!.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click();
				await expect
					.poll(() => dock()!.querySelector('button[aria-expanded="true"]'))
					.not.toBeNull();
			} else if (s.act === 'click') {
				dock()!.querySelectorAll<HTMLButtonElement>('button[aria-label]')[1].click();
				await expect
					.poll(() =>
						screen.container.querySelector('[data-tool-call-id] button[aria-expanded="true"]')
					)
					.not.toBeNull();
			}
			await new Promise((r) => setTimeout(r, 900));
			const d = dock();
			if (d) {
				const box = d.getBoundingClientRect();
				const column = screen.container.querySelector('[data-message-id]')?.getBoundingClientRect();
				console.log(
					`GEOM ${s.name} dock=${Math.round(box.left)}..${Math.round(box.right)} x ${Math.round(box.top)}..${Math.round(box.bottom)} visible=${getComputedStyle(d).display !== 'none'} badges=${d.querySelectorAll('[data-offscreen]').length} columnRight=${column ? Math.round(column.right) : '-'}`
				);
			}
			await browserPage.screenshot({ path: `${SHOTS}/${ROUND}-${s.name}.png`, scale: 'css' });
		});
	}
});
