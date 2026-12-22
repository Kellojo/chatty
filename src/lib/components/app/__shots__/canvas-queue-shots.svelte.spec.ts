import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page as browserPage } from 'vitest/browser';
import { setMode } from 'mode-watcher';
import '../../../../routes/layout.css';
import Harness from './CanvasQueueHarness.svelte';

// Screenshots of the queued messages over the canvas board, for UI review loops.
// Run with VITE_CANVAS_QUEUE_SHOTS=<dir> (and VITE_CANVAS_QUEUE_ROUND=r<N>).
const SHOTS = import.meta.env.VITE_CANVAS_QUEUE_SHOTS as string | undefined;
const ROUND = (import.meta.env.VITE_CANVAS_QUEUE_ROUND as string | undefined) ?? 'r1';

const message = (id: number, text: string, files = 0) => ({
	id: `q${id}`,
	text,
	files: Array.from({ length: files }, (_, i) => ({
		type: 'file' as const,
		url: `/f${i}`,
		mediaType: 'image/png',
		filename: `sketch-${i + 1}.png`
	})),
	createdAt: id
});
const ONE = [message(1, 'Also liking the fallen tower idea, maybe this can be incorporated')];
const THREE = [
	...ONE,
	message(
		2,
		'Make the second biome colder, with snow on the ledges and a frozen waterfall that you climb behind',
		2
	),
	message(3, '', 1)
];
const MANY = Array.from({ length: 9 }, (_, i) => message(i, `Follow-up idea number ${i + 1}`));

type Shot = {
	name: string;
	queued: ReturnType<typeof message>[];
	light?: boolean;
	width?: number;
	paused?: boolean;
	attached?: boolean;
	drawer?: boolean;
	focus?: boolean;
};
const STATES: Shot[] = [
	{ name: 'one-dark', queued: ONE },
	{ name: 'one-light', queued: ONE, light: true },
	{ name: 'three-focus-dark', queued: THREE, focus: true },
	{ name: 'many-light', queued: MANY, light: true },
	{ name: 'paused-dark', queued: THREE, paused: true },
	{ name: 'editing-dark', queued: ONE, attached: false },
	{ name: 'drawer-dark', queued: THREE, drawer: true },
	{ name: 'mobile-dark', queued: THREE, width: 390 }
];

afterEach(() => {
	document.documentElement.classList.remove('dark');
	setMode('light');
});

describe.skipIf(!SHOTS)('Canvas queue screenshots', () => {
	for (const s of STATES) {
		it(s.name, async () => {
			const width = s.width ?? 1280;
			const height = width < 640 ? 844 : 800;
			document.documentElement.classList.toggle('dark', !s.light);
			setMode(s.light ? 'light' : 'dark');
			document.body.style.margin = '0';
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
				queued: s.queued,
				paused: s.paused,
				attached: s.attached,
				drawer: s.drawer,
				height
			});
			const tray = screen.getByRole('region', { name: 'Queued messages' });
			await expect.element(tray).toBeVisible();
			if (s.focus) {
				const edit = screen.getByRole('button', { name: 'Edit queued message' }).nth(1).element();
				(edit as HTMLElement).focus({ focusVisible: true } as FocusOptions);
			}
			await new Promise((r) => setTimeout(r, 400));
			const box = tray.element().getBoundingClientRect();
			console.log(
				`GEOM ${s.name} w=${innerWidth} tray=${Math.round(box.left)}..${Math.round(box.right)} x ${Math.round(box.top)}..${Math.round(box.bottom)} dark=${document.documentElement.classList.contains('dark')}`
			);
			await browserPage.screenshot({ path: `${SHOTS}/${ROUND}-${s.name}.png`, scale: 'css' });
		});
	}
});
