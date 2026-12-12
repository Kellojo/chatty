import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page as browserPage } from 'vitest/browser';
import { setMode } from 'mode-watcher';
import '../../../../routes/layout.css';
import type { CodingPendingRequest } from '$lib/coding-environments.js';
import Harness from './QuestionCardHarness.svelte';

// Screenshots of the pending-question card above the queue and composer, for UI review loops.
// Run with VITE_QUESTION_SHOTS=<dir> (and VITE_QUESTION_ROUND=r<N>).
const SHOTS = import.meta.env.VITE_QUESTION_SHOTS as string | undefined;
const ROUND = (import.meta.env.VITE_QUESTION_ROUND as string | undefined) ?? 'r1';

const LONG: CodingPendingRequest = {
	requestId: 'r1',
	kind: 'question',
	questionId: 'q',
	title:
		"Five rounds of hill climbing on the cave layouts went 6.5 → 7.3 → 7.6 → 7.6 → 7.6 (target above 9), so the loop is stuck. The reviewer's remaining asks are guaranteed beats (a hall always groans or shows a silhouette on sonar, a grotto always knocks or pings back, the first grotto always has a cache), which pulls against the 'mostly nothing happens' quiet. Its fork and rift shots also keep coming out near-black, which costs points every round. How should I go on?",
	detail: 'Next step',
	options: [
		{
			id: 'Assets loop next (Recommended)',
			label: 'Assets loop next',
			description:
				"Leave the layouts at 7.6 and start the second loop: hill climb each new asset (coral, fans, crystals, strands, bulbs, roots, caps, rims, shafts) against the game's existing style."
		},
		{
			id: 'Two more layout rounds',
			label: 'Two more layout rounds',
			description:
				'Add the guaranteed small beats (hall groan, grotto knock/ping, first-grotto cache) and fix the dark fork/rift shots, then re-review, up to round 7.'
		},
		{ id: 'Stop here', label: 'Stop here', description: "Keep what's done and stop both loops." }
	],
	allowFreeText: true,
	createdAt: 0,
	recommendedOptionId: 'Assets loop next (Recommended)'
};

const SHORT: CodingPendingRequest = {
	requestId: 'r2',
	kind: 'question',
	questionId: 'q',
	title: 'Which database should the sync service use?',
	detail: 'Database',
	options: [
		{ id: 'sqlite', label: 'SQLite' },
		{ id: 'pg', label: 'Postgres' },
		{ id: 'none', label: 'Keep it in memory' }
	],
	allowFreeText: true,
	createdAt: 0,
	recommendedOptionId: 'sqlite'
};

const AGENT: CodingPendingRequest = {
	requestId: 'r3',
	kind: 'question',
	title: 'Should I book the 7:40 train or the 9:10 one?',
	detail: null,
	options: [
		{ id: 'option-1', label: '9:10', description: 'Arrives 12:05, one change in Linz' },
		{ id: 'option-0', label: '7:40', description: 'Arrives 10:20, direct, €12 more' },
		{ id: 'decide', label: 'Decide yourself' }
	],
	allowFreeText: true,
	createdAt: 0,
	recommendedOptionId: 'option-1',
	deferOptionId: 'decide'
};

const QUEUED = [
	{
		id: 'q1',
		text: "don't copy the particles/floaters from the screenshots, you'r previous one was better and the new ones look out of place against the dark water",
		files: [],
		createdAt: 0
	}
];

type Shot = {
	name: string;
	request: CodingPendingRequest;
	width?: number;
	dark?: boolean;
	queued?: boolean;
	agent?: boolean;
	hover?: number;
	/** Open the long question in full. */
	expand?: boolean;
};

const STATES: Shot[] = [
	{ name: 'long-queued-light', request: LONG, queued: true },
	{ name: 'long-queued-dark', request: LONG, queued: true, dark: true },
	{ name: 'long-hover-light', request: LONG, hover: 1 },
	{ name: 'long-queued-mobile', request: LONG, queued: true, width: 390 },
	{ name: 'long-expanded-mobile', request: LONG, queued: true, width: 390, expand: true },
	{ name: 'short-light', request: SHORT },
	{ name: 'short-mobile-dark', request: SHORT, width: 390, dark: true },
	{ name: 'agent-defer-light', request: AGENT, agent: true, queued: true }
];

afterEach(() => {
	document.documentElement.classList.remove('dark');
	setMode('light');
});

describe.skipIf(!SHOTS)('Question card screenshots', () => {
	for (const s of STATES) {
		it(s.name, async () => {
			const width = s.width ?? 1280;
			const height = s.width ? 844 : 800;
			if (s.dark) {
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
				request: s.request,
				queued: s.queued ? (QUEUED as never) : [],
				agent: s.agent,
				height
			});
			const card = screen.container.querySelector('section[aria-labelledby]');
			expect(card).not.toBeNull();
			if (s.hover !== undefined) {
				const rows = card!.querySelectorAll<HTMLElement>('[role="group"] button');
				await browserPage.elementLocator(rows[s.hover]).hover();
			}
			if (s.expand) {
				const more = [...card!.querySelectorAll('button')].find((b) =>
					b.textContent?.includes('full question')
				);
				expect(more).toBeDefined();
				more!.click();
			}
			await new Promise((r) => setTimeout(r, 400));
			await browserPage.screenshot({ path: `${SHOTS}/${ROUND}-${s.name}.png`, scale: 'css' });
		});
	}
});
