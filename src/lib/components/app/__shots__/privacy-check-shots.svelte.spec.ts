import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page as browserPage } from 'vitest/browser';
import { setMode } from 'mode-watcher';
import '../../../../routes/layout.css';
import type { PrivacyCheck } from '$lib/private-data.js';
import Harness from './PrivacyCheckHarness.svelte';

// Screenshots of the automatic privacy check in the chat, for UI review loops.
// Run with VITE_PRIVACY_CHECK_SHOTS=<dir> (and VITE_PRIVACY_CHECK_ROUND=r<N>).
const SHOTS = import.meta.env.VITE_PRIVACY_CHECK_SHOTS as string | undefined;
const ROUND = (import.meta.env.VITE_PRIVACY_CHECK_ROUND as string | undefined) ?? 'r1';

const text = (t: string) => ({ type: 'text', text: t });
const user = (id: string, t: string, extra: unknown[] = []) => ({
	id,
	role: 'user',
	parts: [text(t), ...extra]
});
const assistant = (id: string, parts: unknown[]) => ({ id, role: 'assistant', parts });

const EARLIER = [
	user('u1', 'What should I bring to a dentist appointment for a crown?'),
	assistant('a1', [
		text(
			'Bring your insurance card, a list of medications, and any earlier X-rays if you changed practices. Eat beforehand, as the numbness can last a few hours.'
		)
	])
];
const ASK = user(
	'u2',
	'My policy number is 48-221-907 and they diagnosed a cracked molar. Can you draft the claim letter?'
);
const DRAFT = text(
	"Here's a draft you can adapt:\n\n> Dear claims team, I'm submitting a claim for treatment of a cracked molar (policy 48-221-907)…\n\nAttach the invoice and the dentist's report."
);
const NOTICE = {
	type: 'data-privacy-notice',
	data: { reason: 'Marked private automatically', source: 'message', labels: ['health', 'IDs'] }
};
const IMAGE = {
	type: 'file',
	mediaType: 'image/png',
	filename: 'xray.png',
	url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
};

const clear = (kind: 'message' | 'reply'): PrivacyCheck => ({ kind, state: 'clear' });
const EARLIER_CLEAR = { u1: clear('message'), a1: clear('reply') };

type Shot = {
	name: string;
	messages: unknown[];
	checks: Record<string, PrivacyCheck>;
	waiting?: 'message' | 'reply' | null | false;
	width?: number;
	light?: boolean;
	/** Open the "checked" mark's explanation. */
	focusMark?: boolean;
};

const STATES: Shot[] = [
	{
		name: 'checking-message-dark',
		messages: [...EARLIER, ASK],
		checks: { ...EARLIER_CLEAR, u2: { kind: 'message', state: 'checking' } },
		waiting: 'message'
	},
	{
		name: 'checking-message-light',
		messages: [...EARLIER, ASK],
		checks: { ...EARLIER_CLEAR, u2: { kind: 'message', state: 'checking' } },
		waiting: 'message',
		light: true
	},
	{
		name: 'clear-tooltip-light',
		messages: [...EARLIER, user('u2', 'Here is the X-ray they gave me.', [IMAGE])],
		checks: { ...EARLIER_CLEAR, u2: { kind: 'message', state: 'clear', unread: ['images'] } },
		waiting: null,
		light: true,
		focusMark: true
	},
	{
		name: 'reply-checking-dark',
		messages: [...EARLIER],
		checks: { u1: clear('message'), a1: { kind: 'reply', state: 'checking' } },
		waiting: false
	},
	{
		name: 'late-message-dark',
		messages: [...EARLIER, ASK],
		checks: { ...EARLIER_CLEAR, u2: { kind: 'message', state: 'late' } },
		waiting: null
	},
	{
		name: 'paused-light',
		messages: [...EARLIER, ASK],
		checks: { ...EARLIER_CLEAR, u2: { kind: 'message', state: 'paused' } },
		waiting: null,
		light: true
	},
	{
		name: 'made-private-dark',
		messages: [...EARLIER, ASK, assistant('a2', [NOTICE, DRAFT])],
		checks: {
			...EARLIER_CLEAR,
			u2: { kind: 'message', state: 'private', labels: ['health', 'IDs'], promoted: true }
		},
		waiting: false
	},
	{
		name: 'mobile-late-light',
		messages: [...EARLIER, ASK],
		checks: { ...EARLIER_CLEAR, u2: { kind: 'message', state: 'late' } },
		waiting: null,
		width: 390,
		light: true
	},
	{
		name: 'mobile-checking-dark',
		messages: [...EARLIER, ASK],
		checks: { ...EARLIER_CLEAR, u2: { kind: 'message', state: 'checking' } },
		waiting: 'message',
		width: 390
	}
];

afterEach(() => {
	document.documentElement.classList.remove('dark');
	setMode('light');
});

describe.skipIf(!SHOTS)('Privacy check screenshots', () => {
	for (const s of STATES) {
		it(s.name, async () => {
			const width = s.width ?? 1280;
			const height = width < 500 ? 844 : 800;
			if (!s.light) {
				document.documentElement.classList.add('dark');
				setMode('dark');
			}
			// Stills: the breathing shields at full strength, not wherever the pulse froze.
			const still = document.createElement('style');
			still.textContent = '.animate-pulse { animation: none !important; }';
			document.head.append(still);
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
				checks: s.checks,
				waiting: s.waiting,
				height
			});
			await new Promise((r) => setTimeout(r, 1500));
			if (s.focusMark) {
				const mark = screen.container.querySelector<HTMLButtonElement>(
					'[data-message-id="u2"] button[data-privacy-check="clear"]'
				)!;
				mark.focus({ focusVisible: true } as FocusOptions);
				await expect
					.poll(() => document.querySelector('[data-slot="tooltip-content"]'))
					.not.toBeNull();
				await new Promise((r) => setTimeout(r, 300));
			}
			expect(screen.container.querySelector('[data-message-id]')).not.toBeNull();
			await browserPage.screenshot({ path: `${SHOTS}/${ROUND}-${s.name}.png`, scale: 'css' });
		});
	}
});
