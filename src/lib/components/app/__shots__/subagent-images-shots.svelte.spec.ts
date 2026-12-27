import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { commands, page as browserPage, userEvent } from 'vitest/browser';
import { setMode } from 'mode-watcher';
import '../../../../routes/layout.css';
import SubagentTranscript from '../SubagentTranscript.svelte';
import Harness from './SubagentCardHarness.svelte';

// Screenshots of what a coding task's subagents look at: the card's previews, the viewer
// and the transcript. Run with VITE_SUBAGENT_IMAGE_SHOTS=<dir>, VITE_SUBAGENT_IMAGE_FILES=
// <dir>/a.jpg,<dir>/b.jpg,… (the images shown) and VITE_SUBAGENT_IMAGE_ROUND=r<N>.
const SHOTS = import.meta.env.VITE_SUBAGENT_IMAGE_SHOTS as string | undefined;
const FILES = ((import.meta.env.VITE_SUBAGENT_IMAGE_FILES as string | undefined) ?? '')
	.split(',')
	.filter(Boolean);
const ROUND = (import.meta.env.VITE_SUBAGENT_IMAGE_ROUND as string | undefined) ?? 'r1';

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
let sources: { name: string; url: string }[] = [];

beforeAll(async () => {
	if (!SHOTS) return;
	sources = await Promise.all(
		FILES.map(async (file) => ({
			name: file.split('/').at(-1)!,
			url: `data:image/jpeg;base64,${await commands.readFile(file, 'base64')}`
		}))
	);
});

const tool = (id: string, toolName: string, input: unknown, output?: unknown) => ({
	type: 'dynamic-tool',
	toolName,
	toolCallId: id,
	state: output ? 'output-available' : 'input-available',
	input,
	...(output ? { output } : {})
});
const subagent = (id: string, description: string, ago: number, result?: string) =>
	tool(
		id,
		'subagent',
		{
			description,
			prompt: `${description}. Check it with screenshots.`,
			provider: 'claudeAgent',
			running: !result,
			startedAt: s(ago),
			...(result ? { completedAt: s(40) } : { activeAt: s(4) }),
			progress: result ? null : 'Running cd /c/Users/me/AppData/Local/Temp/claude/46ac6…'
		},
		result
	);

const HELM = subagent('helm', 'Rebuild the helm and bow window', 731);
const SONAR = subagent('sonar', 'Rough playable sonar console', 402);
const MENU = subagent(
	'menu',
	'Review the menu pictures',
	260,
	'The menu reads well at 1080p. The graphics page cuts off its last row on small screens, and the version label sits on the submarine.'
);
const LOGIC = subagent('logic', 'Fix breaker save and load', 188);

/** What the activity lookup says: steps so far, the latest ones, and how many images. */
const ACTIVITY: Record<string, { steps: number; recent: string[]; from: number; images: number }> =
	{
		helm: {
			steps: 84,
			recent: [
				'Edited helm.gd',
				'godot --headless --script tools/shots.gd -- helm bow_window',
				'Read 03_bow_window_docked.jpg'
			],
			from: 0,
			images: 6
		},
		sonar: {
			steps: 37,
			recent: ['Searched: sweep_angle', 'Edited console.gd', 'Read 04_sonar.jpg'],
			from: 4,
			images: 3
		},
		menu: {
			steps: 12,
			recent: ['Read 00e_menu.jpg', 'Read 00e2_menu_small.png'],
			from: 0,
			images: 1
		},
		logic: {
			steps: 9,
			recent: ['Read breaker.gd', 'godot --headless -s tests/run.gd'],
			from: 0,
			images: 0
		}
	};
const imagesOf = (id: string) => {
	const { from, images } = ACTIVITY[id];
	// More than there are files for, as a long game task has.
	const list = Array.from({ length: images }, (_, i) => sources[(from + i) % sources.length]);
	return [...(id === 'helm' ? sources : []), ...list].map((source, i, all) => ({
		id: `${id}-${i}`,
		name: source.name,
		url: source.url,
		thumbUrl: source.url,
		at: s(12 + (all.length - 1 - i) * 70)
	}));
};

const chat = (...parts: unknown[]) => [
	{
		id: 'u1',
		role: 'user',
		parts: [
			{
				type: 'text',
				text: 'Get the submarine interior playable. Use subagents and check the look.'
			}
		]
	},
	{
		id: 'a1',
		role: 'assistant',
		parts: [
			...parts,
			{
				type: 'text',
				text: 'The interior is split up. I merge each part once its pictures hold up.'
			}
		]
	}
];

const READS = () =>
	sources.map(({ name }, i) =>
		tool(`r${i}`, 'Read', { file_path: `C:/g/${name}` }, { note: 'Output not loaded' })
	);

/** The main agent looking at pictures itself: one on its own, then several in a row. */
const OWN_READS = () => [
	{ type: 'text', text: 'The menu first, then every station.' },
	tool(
		'own-shoot',
		'run_command',
		{ command: 'cd "C:/my game"\ngodot --headless --script tools/shots.gd -- menu' },
		{ exitCode: 0 }
	),
	tool('r0', 'Read', { file_path: 'C:/g/sheet.jpg' }, { note: 'Output not loaded' }),
	{ type: 'text', text: 'The menu holds up. Now the stations.' },
	...READS().slice(1)
];
/** Still at it: the last read has no picture yet. */
const OWN_LIVE = () => [
	{ type: 'text', text: 'Now the stations.' },
	...READS().slice(1, 8),
	tool('own-next', 'Read', { file_path: 'C:/g/05_engine.jpg' })
];
/** A picture among other steps, folded away together. */
const OWN_MIXED = () => [
	{ type: 'text', text: 'Fixing the helm light.' },
	tool('mix-1', 'Read', { file_path: 'C:/g/helm.gd' }, { note: 'Output not loaded' }),
	tool('mix-2', 'edit_files', { files: ['C:/g/helm.gd'] }, { additions: 4, deletions: 1 }),
	tool('mix-3', 'run_command', { command: 'godot --headless -s tools/shots.gd' }, { exitCode: 0 }),
	...READS().slice(5, 6)
];
/** Before and after, two reads in a row; then one wide picture. */
const OWN_PAIR = () => [
	{ type: 'text', text: 'Before and after the light fix.' },
	...READS().slice(5, 7),
	{ type: 'text', text: 'Better. The sonar next.' },
	...READS().slice(7, 8)
];
const imageSource = (id: string) => {
	const { url } = id === 'last' ? sources[4] : sources[Number(id.slice(1))];
	return { url, thumbUrl: url };
};

/** Keeps the page from hearing that a picture has loaded. */
const swallow = (e: Event) => e.stopImmediatePropagation();

type Shot = {
	name: string;
	parts?: unknown[] | (() => unknown[]);
	/** Shown instead of the chat. */
	transcript?: boolean;
	light?: boolean;
	width?: number;
	height?: number;
	/** Opens the subagent details, or the image whose label starts like this. */
	open?: boolean | string;
	pick?: string;
	viewer?: boolean;
	/** The main agent is still working: nothing follows its steps yet. */
	live?: boolean;
	/** The mouse is over the image whose label starts like this. */
	hover?: string;
	/** The pictures are still on their way. */
	loading?: boolean;
};
const PHONE = { width: 390, height: 844 };
const ALL = [HELM, SONAR, MENU, LOGIC];
// Opening the card is remembered, so the folded shots come first.
const STATES: Shot[] = [
	{ name: 'main-chat-dark', parts: OWN_READS },
	{ name: 'main-chat-phone-light', parts: OWN_READS, light: true, ...PHONE },
	{ name: 'main-live-dark', parts: OWN_LIVE, live: true },
	{ name: 'main-loading-dark', parts: OWN_READS, loading: true },
	{ name: 'main-hover-dark', parts: OWN_READS, hover: 'Open 00e' },
	{ name: 'main-mixed-dark', parts: OWN_MIXED },
	{ name: 'main-loading-phone-dark', parts: OWN_READS, loading: true, ...PHONE },
	{ name: 'main-pair-light', parts: OWN_PAIR, light: true },
	{ name: 'main-pair-phone-dark', parts: OWN_PAIR, ...PHONE },
	{ name: 'main-viewer-dark', parts: OWN_READS, open: 'Open 00e' },
	{ name: 'folded-dark', parts: ALL },
	{ name: 'folded-phone-light', parts: ALL, light: true, ...PHONE },
	{ name: 'open-dark', parts: ALL, open: true },
	{ name: 'open-light', parts: ALL, light: true, pick: 'Rough playable sonar' },
	{ name: 'open-phone-dark', parts: ALL, ...PHONE },
	{ name: 'beside-dark', parts: ALL, width: 1600, height: 900 },
	{
		name: 'beside-done-light',
		parts: ALL,
		light: true,
		width: 1600,
		height: 900,
		pick: 'Review the menu'
	},
	{ name: 'one-light', parts: [HELM], light: true },
	{ name: 'no-images-dark', parts: ALL, pick: 'Fix breaker' },
	{ name: 'viewer-dark', parts: ALL, viewer: true },
	{ name: 'transcript-dark', transcript: true, width: 1280 },
	{ name: 'transcript-phone-light', transcript: true, light: true, ...PHONE }
];

afterEach(() => {
	document.removeEventListener('load', swallow, true);
	document.documentElement.classList.remove('dark');
	setMode('light');
	vi.unstubAllGlobals();
});

const transcript = () => ({
	subagent: {
		id: 'helm',
		description: 'Rebuild the helm and bow window',
		parentId: 'chat-1',
		parentTitle: 'Submarine interior',
		parentIsChat: true,
		status: 'completed',
		startedAt: s(731),
		endedAt: s(5),
		error: null,
		progress: null
	},
	messages: [
		['user', [{ type: 'text', text: 'Rebuild the helm. Check it with screenshots.' }]],
		[
			'assistant',
			[
				{ type: 'text', text: "I'll look at every station first." },
				...READS(),
				{ type: 'text', text: 'The helm is too dark. I raise the fill light and shoot it again.' },
				tool(
					'c1',
					'run_command',
					{ command: 'godot --headless --script tools/shots.gd -- helm' },
					{ exitCode: 0 }
				),
				tool('last', 'Read', { file_path: 'C:/g/02_helm.jpg' }, { note: 'Output not loaded' }),
				{ type: 'text', text: 'The gauges read clearly now.' }
			]
		]
	].map(([role, parts], i) => ({
		id: `m${i}`,
		conversationId: 'chat-1',
		role,
		parts,
		status: 'complete',
		error: null,
		usage: null,
		createdAt: s(700)
	})),
	timeFormat: 'auto',
	conversationId: 'chat-1',
	source: '/none',
	imageSource
});

function messages({ parts, live }: Shot) {
	const list = chat(...(typeof parts === 'function' ? parts() : parts!));
	if (live) list[1].parts.pop();
	return list;
}

describe.skipIf(!SHOTS || FILES.length < 5)('Subagent image screenshots', () => {
	for (const shot of STATES) {
		it(shot.name, { timeout: 40_000 }, async () => {
			const width = shot.width ?? 1100;
			const height = shot.height ?? 800;
			vi.stubGlobal(
				'fetch',
				vi.fn(async (url: string) => {
					const id = new URL(url, 'http://x').searchParams.get('call') ?? '';
					if (!ACTIVITY[id]) return Response.json({}, { status: 404 });
					const { steps, recent } = ACTIVITY[id];
					return Response.json({ steps, recent, images: imagesOf(id) });
				})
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
			if (shot.loading) document.addEventListener('load', swallow, true);
			await browserPage.viewport(width, height);
			const { container } = shot.transcript
				? render(SubagentTranscript, transcript() as never)
				: render(Harness, {
						// Only the main agent's finished chats are at rest.
						streaming: typeof shot.parts !== 'function' || !!shot.live,
						height,
						messages: messages(shot),
						imageSource
					} as never);
			if (shot.transcript) {
				container.style.cssText = `display:flex;flex-direction:column;height:${height}px`;
			}
			await new Promise((r) => setTimeout(r, 1200));
			const click = async (selector: string) => {
				const button = container.querySelector<HTMLElement>(selector);
				expect(button, selector).not.toBeNull();
				button!.click();
				await new Promise((r) => setTimeout(r, 500));
			};
			if (shot.open === true) await click('[aria-label="Show subagent details"]');
			else if (shot.open) await click(`[aria-label^="${shot.open}"]`);
			if (shot.pick) await click(`[role=group] [aria-label^="${shot.pick}"]`);
			if (shot.viewer) await click('[role=group] [aria-label^="Open "]');
			if (shot.hover) {
				await userEvent.hover(container.querySelector(`[aria-label^="${shot.hover}"]`)!);
			}
			(document.activeElement as HTMLElement | null)?.blur();
			await new Promise((r) => setTimeout(r, 1000));
			const card = container.querySelector<HTMLElement>('[role=group][aria-label^="Subagents"]');
			const box = card?.getBoundingClientRect();
			const pane = card?.querySelector('.\\@container\\/details');
			// What it says and where it is, to check a shot without opening it.
			await commands.writeFile(
				`${SHOTS}/${ROUND}-${shot.name}.txt`,
				(box
					? `${Math.round(box.width)}x${Math.round(box.height)} at ${Math.round(box.left)},${Math.round(box.top)} `
					: '') +
					`${pane ? `details ${pane.scrollHeight}/${pane.clientHeight} ` : ''}${[...container.querySelectorAll('img')].filter((i) => i.naturalWidth > 0).length} images ` +
					`${[...container.querySelectorAll('button:has(> img)')]
						.map((tile) => tile.getBoundingClientRect())
						.map((r) => `${Math.round(r.width)}x${Math.round(r.height)}`)
						.join(' ')} ` +
					(card ?? container).innerText.replace(/\s+/g, ' ')
			);
			expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
			// The chat scrolls on its own, so the page's width alone doesn't show an overflow.
			for (const el of container.querySelectorAll('.overflow-y-auto')) {
				expect(el.scrollWidth).toBeLessThanOrEqual(el.clientWidth);
			}
			await browserPage.screenshot({ path: `${SHOTS}/${ROUND}-${shot.name}.png`, scale: 'css' });
		});
	}
});
