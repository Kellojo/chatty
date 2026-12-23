import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import SubagentImages from './SubagentImages.svelte';

const pixel = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const images = Array.from({ length: 7 }, (_, i) => ({
	id: `${i + 1}`,
	name: `${i + 1}.png`,
	url: pixel,
	thumbUrl: pixel,
	at: null
}));
const labels = (container: Element) =>
	[...container.querySelectorAll('button')].map((b) => b.getAttribute('aria-label'));

describe('SubagentImages strip', () => {
	it('keeps the latest images in sight while the subagent works', () => {
		const { container } = render(SubagentImages, { images, variant: 'strip', live: true });
		expect(labels(container)).toEqual([
			'Show 4 more images',
			'Open 5.png',
			'Open 6.png',
			'Open 7.png'
		]);
	});

	it('starts at the first image once it is done', () => {
		const { container } = render(SubagentImages, { images, variant: 'strip' });
		expect(labels(container)).toEqual([
			'Open 1.png',
			'Open 2.png',
			'Open 3.png',
			'Show 4 more images'
		]);
	});
});
