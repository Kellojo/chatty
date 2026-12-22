import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { commands, page as browserPage } from 'vitest/browser';
import { setMode } from 'mode-watcher';
import '../../../../routes/layout.css';
import Harness from './SubagentCardHarness.svelte';

// Screenshots of the chat's subagent card, for UI review loops.
// Run with VITE_SUBAGENT_CARD_SHOTS=<dir> (and VITE_SUBAGENT_CARD_ROUND=r<N>).
const SHOTS = import.meta.env.VITE_SUBAGENT_CARD_SHOTS as string | undefined;
const ROUND = (import.meta.env.VITE_SUBAGENT_CARD_ROUND as string | undefined) ?? 'r1';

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

type Ending = { status: 'completed' | 'failed'; result?: string; error?: string; took: number };

const subagent = (id: string, description: string, ending?: Ending) => ({
	type: 'dynamic-tool',
	toolName: 'run_subagent',
	toolCallId: id,
	state: ending ? 'output-available' : 'input-available',
	input: { description, prompt: `${description}. Report back with sources.` },
	...(ending
		? {
				output: {
					content: [
						{
							type: 'text',
							text: JSON.stringify({
								status: ending.status,
								result: ending.result ?? null,
								truncated: false,
								error: ending.error ?? null,
								conversationId: `sub-${id}`,
								startedAt: s(ending.took + 20),
								endedAt: s(20)
							})
						}
					],
					isError: ending.status === 'failed'
				}
			}
		: {})
});

/** What the live lookup says about the ones at work; missing: still handing off. */
const LIVE: Record<string, { ago: number; quiet?: number; steps: number; recent: string[] }> = {
	kits: {
		ago: 281,
		steps: 7,
		recent: [
			'Fetched: https://acinfinity.com/cabinet-fans',
			'Web search: cabinet fan home assistant',
			'Fetched: https://geizhals.de/?cat=gehlue12'
		]
	},
	compare: {
		ago: 281,
		quiet: 185,
		steps: 4,
		recent: [
			'Fetched: https://www.arctic.de/p12-pwm',
			'Web search: NF-A12x25 noise 800 rpm',
			'Fetched: https://noctua.at/en/nf-a12x25-pwm'
		]
	},
	esp: {
		ago: 208,
		steps: 3,
		recent: [
			'Web search: esphome fan controller',
			'Fetched: https://esphome.io/components/fan/speed',
			'Web search: esphome 4-pin pwm fan'
		]
	}
};

const REPORT: Ending = {
	status: 'completed',
	took: 38,
	result:
		'AC Infinity controllers work with Home Assistant through a community integration. It polls their cloud, so it stops working offline. The UIS fans need the controller.'
};
const REFUSED: Ending = {
	status: 'failed',
	took: 70,
	error: 'synology.com refused the request (403)'
};
const FOUND: Ending = { status: 'completed', took: 240, result: 'Three kits fit the cabinet.' };

const user = {
	id: 'u1',
	role: 'user',
	parts: [
		{
			type: 'text',
			text: 'Can you research premade cabinet fans that work with Home Assistant? Use subagents.'
		}
	]
};
const TEXT = {
	type: 'text',
	text: [
		'While those run, here is what already matters for a closed cabinet.',
		'**Airflow first.** A single 120 mm fan at the rear, pulling warm air out near the top, does more than two fans inside that only stir it.',
		'**Noise.** At 600 to 800 rpm a good 120 mm fan stays below the drives themselves, so the speed control matters more than the brand.',
		"I'll add specific products and prices once the research is back."
	].join('\n\n')
};
const reply = (...parts: unknown[]) => [user, { id: 'a1', role: 'assistant', parts }];

const KITS = 'Research premade cabinet fans';
const COMPARE = 'Compare Noctua and Arctic 120 mm fans';
const SYNO = 'Look up Synology disk temperature sensors';
const INFINITY = 'Check AC Infinity Home Assistant support';
const ESP = 'Find ESPHome PWM fan controllers';

const WORKING = reply(
	subagent('kits', KITS),
	subagent('esp', ESP),
	subagent('new', 'Check dust filters for 120 mm intakes'),
	TEXT
);
const MIXED = reply(
	subagent('kits', KITS),
	subagent('compare', COMPARE),
	subagent('syno', SYNO, REFUSED),
	subagent('infinity', INFINITY, REPORT),
	subagent('esp', ESP),
	TEXT
);
const FAILED = reply(
	subagent('kits', KITS),
	subagent('syno', SYNO, REFUSED),
	subagent('infinity', INFINITY, REPORT),
	subagent('esp', ESP),
	TEXT
);
const FINISHED = reply(
	subagent('kits', KITS, FOUND),
	subagent('syno', SYNO, REFUSED),
	subagent('infinity', INFINITY, REPORT),
	subagent('esp', ESP, FOUND),
	TEXT
);
const MANY = reply(
	...Array.from({ length: 8 }, (_, i) => subagent(`d${i}`, `Price check, shop ${i + 1}`, FOUND)),
	subagent('kits', KITS),
	subagent('compare', COMPARE),
	subagent('esp', ESP),
	TEXT
);
const ONE = reply(subagent('kits', KITS), TEXT);

function stubFetch() {
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string) => {
			const id = /toolCallId=([^&]+)/.exec(String(url))?.[1] ?? '';
			const live = LIVE[id];
			if (!live) return Response.json({ subagent: null });
			return Response.json({
				subagent: {
					id: `sub-${id}`,
					description: 'x',
					parentId: 'chat-1',
					parentTitle: 'Chat',
					parentIsChat: true,
					status: 'running',
					startedAt: s(live.ago),
					endedAt: null,
					error: null,
					progress: {
						steps: live.steps,
						current: live.recent.at(-1),
						recent: live.recent,
						activeAt: s(live.quiet ?? 3)
					}
				}
			});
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
	/** Rendered next, once the first messages showed: the turn moved on. */
	then?: unknown[];
	width?: number;
	height?: number;
	light?: boolean;
	queued?: boolean;
	/** Click the subagent whose icon has this name, or open a folded card. */
	pick?: string;
	open?: boolean;
	wait?: number;
};

const QUEUED = [
	{
		id: 'q1',
		text: 'Additionally I have two be quiet! Silent Wings 3 fans here, how could they be set up?',
		files: [],
		createdAt: NOW
	}
];
const PHONE = { width: 390, height: 844 };

// Opening the folded line is remembered, so those shots come last.
const STATES: Shot[] = [
	{ name: 'working-dark', messages: WORKING },
	{ name: 'quiet-light', messages: MIXED, light: true, wait: 16_000 },
	{ name: 'failed-dark', messages: ONE, then: FAILED },
	{ name: 'finished-one-light', messages: MIXED, light: true, pick: INFINITY },
	{ name: 'many-dark', messages: MANY, pick: KITS },
	{ name: 'one-light', messages: ONE, light: true },
	{ name: 'all-finished-dark', messages: WORKING, then: FINISHED, wait: 11_000 },
	{ name: 'inline-queued-dark', messages: MIXED, width: 1000, queued: true },
	{ name: 'phone-folded-light', messages: MIXED, light: true, ...PHONE },
	{ name: 'phone-open-dark', messages: MIXED, open: true, ...PHONE }
];

describe.skipIf(!SHOTS)('Subagent card screenshots', () => {
	for (const shot of STATES) {
		it(shot.name, { timeout: 40_000 }, async () => {
			const width = shot.width ?? 1440;
			const height = shot.height ?? 720;
			stubFetch();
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
			const props = { streaming: true, queued: shot.queued ? QUEUED : [], height };
			const screen = render(Harness, { ...props, messages: shot.messages } as never);
			const card = () =>
				screen.container.querySelector<HTMLElement>('[role="group"][aria-label^="Subagents"]');
			await expect.poll(card, { timeout: 3000 }).not.toBeNull();
			await new Promise((r) => setTimeout(r, 1500));
			if (shot.then) await screen.rerender({ ...props, messages: shot.then } as never);
			if (shot.open) card()!.querySelector<HTMLElement>('[aria-expanded="false"]')!.click();
			if (shot.pick) card()!.querySelector<HTMLElement>(`[aria-label^="${shot.pick}"]`)!.click();
			await new Promise((r) => setTimeout(r, shot.wait ?? 1200));
			const box = card()!.getBoundingClientRect();
			// What the card says and where it is, to check a shot without opening it.
			await commands.writeFile(
				`${SHOTS}/${ROUND}-${shot.name}.txt`,
				`${Math.round(box.left)}..${Math.round(box.right)} x ${Math.round(box.top)}..${Math.round(box.bottom)} ${card()!.innerText.replace(/\s+/g, ' ')}`
			);
			expect(box.right).toBeLessThanOrEqual(width);
			await browserPage.screenshot({ path: `${SHOTS}/${ROUND}-${shot.name}.png`, scale: 'css' });
		});
	}
});
