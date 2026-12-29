import { createRawSnippet } from 'svelte';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import CanvasDrawer from './CanvasDrawer.svelte';

const children = createRawSnippet(() => ({ render: () => '<p data-transcript>Hello</p>' }));
const transcript = () => document.querySelector('[data-transcript]');

describe('CanvasDrawer', () => {
	it('mounts the transcript when first opened, and keeps it when closed again', async () => {
		const screen = render(CanvasDrawer, { open: false, onclose: () => {}, children });
		expect(transcript()).toBeNull();
		await screen.rerender({ open: true });
		const mounted = transcript();
		expect(mounted).not.toBeNull();
		await screen.rerender({ open: false });
		expect(transcript()).toBe(mounted);
	});
});
