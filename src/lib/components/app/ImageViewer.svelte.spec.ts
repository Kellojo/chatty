import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page, userEvent } from 'vitest/browser';
import '../../../routes/layout.css';
import SubagentImages from './SubagentImages.svelte';

function makeImage(width: number): Promise<string> {
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = 300;
	canvas.getContext('2d')!.fillRect(0, 0, width, 300);
	return new Promise((resolve) =>
		canvas.toBlob((blob) => resolve(URL.createObjectURL(blob!)), 'image/png')
	);
}

const dialog = () => document.querySelector('[role="dialog"]');
const shownWidth = () =>
	dialog()?.querySelector<HTMLImageElement>('img:not(.opacity-0)')?.style.width;

describe('ImageViewer', () => {
	it('keeps images shown when the list refreshes after one failed to load', async () => {
		await page.viewport(1024, 768);
		const [first, last] = await Promise.all([makeImage(400), makeImage(500)]);
		// New objects each time, as when the page data refreshes.
		const images = () =>
			[first, 'data:image/png;base64,AAAA', last].map((url, i) => ({
				id: `${i}`,
				name: `${i}.png`,
				url,
				thumbUrl: first,
				at: null
			}));
		const { rerender } = await render(SubagentImages, { images: images(), variant: 'strip' });
		await page.getByRole('button', { name: 'Open 0.png' }).click();
		await expect.poll(shownWidth).toBe('400px');

		await userEvent.keyboard('{ArrowRight}');
		await expect.poll(() => dialog()?.textContent).toContain('Image not available');
		await userEvent.keyboard('{ArrowRight}');
		await expect.poll(shownWidth).toBe('500px');
		await userEvent.keyboard('+');
		await expect.poll(() => dialog()?.textContent).toContain('150%');

		await rerender({ images: images() });
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(shownWidth()).toBe('500px');
		expect(dialog()?.querySelector('.animate-spin')).toBeNull();
		// Nor does a refresh throw away the zoom.
		expect(dialog()?.textContent).toContain('150%');
	});
});
