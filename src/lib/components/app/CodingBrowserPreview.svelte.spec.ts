import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page as browserPage } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import type { PreviewStreamEvent } from '$lib/coding-preview.js';
// The view measures itself, so its layout has to be the real one.
import '../../../routes/layout.css';
import CodingBrowserPreview from './CodingBrowserPreview.svelte';

class FakeEventSource extends EventTarget {
	static all: FakeEventSource[] = [];
	onerror: (() => void) | null = null;
	close = vi.fn();
	constructor(readonly url: string) {
		super();
		FakeEventSource.all.push(this);
	}
	frame(base64: string) {
		this.dispatchEvent(new MessageEvent('frame', { data: base64 }));
	}
	state(event: PreviewStreamEvent) {
		this.dispatchEvent(new MessageEvent('state', { data: JSON.stringify(event) }));
	}
}

const TAB = {
	tabId: 'tab-1',
	url: 'http://shop.test/',
	title: 'Shop',
	status: 'ready',
	error: null,
	canGoBack: false,
	canGoForward: false
};

function jpeg(color: string): string {
	const canvas = document.createElement('canvas');
	canvas.width = 64;
	canvas.height = 40;
	const context = canvas.getContext('2d')!;
	context.fillStyle = color;
	context.fillRect(0, 0, 64, 40);
	return canvas.toDataURL('image/jpeg').split(',')[1];
}

const page = () => document.querySelector<HTMLCanvasElement>('canvas[aria-label="Page: Shop"]');
const cursor = () => document.querySelector<HTMLElement>('[data-agent-cursor]');
/** Red and blue of the page's middle pixel. */
function middle(): [number, number] {
	const canvas = page();
	if (!canvas) return [-1, -1];
	const { data } = canvas.getContext('2d')!.getImageData(canvas.width / 2, canvas.height / 2, 1, 1);
	return [data[0], data[2]];
}
const showsRed = () => {
	const [red, blue] = middle();
	expect(red).toBeGreaterThan(200);
	expect(blue).toBeLessThan(60);
};

async function openPreview(): Promise<FakeEventSource> {
	render(CodingBrowserPreview, { conversationId: 'c1', open: true });
	await vi.waitFor(() => expect(FakeEventSource.all).toHaveLength(1));
	const stream = FakeEventSource.all[0];
	stream.state({ type: 'viewport', width: 1280, height: 800 });
	stream.state({ type: 'control', canOperate: true, controller: 'agent' });
	stream.frame(jpeg('#ff0000'));
	await vi.waitFor(showsRed);
	return stream;
}

beforeEach(() => {
	FakeEventSource.all = [];
	vi.stubGlobal('EventSource', FakeEventSource);
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => Response.json({ tabs: [TAB] }))
	);
});
afterEach(() => vi.unstubAllGlobals());

describe('CodingBrowserPreview', () => {
	it('settles on one size in the picture-in-picture', async () => {
		vi.stubGlobal('matchMedia', () => ({ matches: true }));
		// Wide enough for it to show.
		await browserPage.viewport(1300, 900);
		render(CodingBrowserPreview, {
			conversationId: 'c1',
			activity: { run: 'r1', calls: 1, tabId: null }
		});
		await vi.waitFor(() => expect(FakeEventSource.all).toHaveLength(1));
		const stream = FakeEventSource.all[0];
		stream.state({ type: 'viewport', width: 1283, height: 797 });
		stream.frame(jpeg('#ff0000'));
		await vi.waitFor(showsRed);
		const sizes = new Set<string>();
		for (let i = 0; i < 20; i++) {
			await new Promise((resolve) => requestAnimationFrame(resolve));
			const box = page()!.getBoundingClientRect();
			if (i >= 5) sizes.add(`${box.width}x${box.height}`);
			expect(box.width).toBeGreaterThan(200);
		}
		expect(sizes.size).toBe(1);
	});

	it('keeps the last picture through junk frames and a reconnect', async () => {
		const stream = await openPreview();
		stream.frame('');
		stream.frame('AAAA');
		await new Promise((resolve) => setTimeout(resolve, 50));
		showsRed();

		stream.state({ type: 'end', reason: 'restart', message: 'The preview restarted' });
		await vi.waitFor(() => expect(FakeEventSource.all).toHaveLength(2), { timeout: 3000 });
		showsRed();

		FakeEventSource.all[1].frame(jpeg('#0000ff'));
		await vi.waitFor(() => expect(middle()[1]).toBeGreaterThan(200));
	});

	it("shows the agent's cursor where it points, until you take control", async () => {
		const stream = await openPreview();
		expect(cursor()).toBeNull();
		stream.state({ type: 'pointer', phase: 'click', x: 640, y: 200, sequence: 1 });
		await vi.waitFor(() => {
			const box = page()!.getBoundingClientRect();
			const at = cursor()!.getBoundingClientRect();
			expect(Math.abs(at.left - (box.left + box.width / 2))).toBeLessThan(2);
			expect(Math.abs(at.top - (box.top + box.height / 4))).toBeLessThan(2);
		});

		stream.state({ type: 'control', canOperate: true, controller: 'you' });
		await vi.waitFor(() => expect(cursor()).toBeNull());
	});
});
