import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import type { BoardItem } from '$lib/boards/items.js';
import { TrustedImageHosts } from '$lib/state/trusted-image-hosts.svelte.js';
import Harness from './ImageItemHarness.svelte';

const image = (id: string): BoardItem => ({
	id,
	type: 'image',
	parentId: null,
	x: 0,
	y: 0,
	w: 330,
	h: 185,
	z: 1,
	rotation: 0,
	html: null,
	createdBy: 'ai',
	aiTurnId: null,
	version: 1,
	updatedAt: 0,
	props: { title: id, src: `https://cdn.invalid/${id}.png` }
});
const sources = () => [...document.querySelectorAll('img')].map((i) => i.getAttribute('src'));

afterEach(() => vi.restoreAllMocks());

describe('ImageItem', () => {
	it('names the blocked host and loads one image through the proxy on request', async () => {
		const post = vi.spyOn(window, 'fetch').mockResolvedValue(new Response(null, { status: 204 }));
		const seen = new Set<string | null>();
		const observer = new MutationObserver(() => sources().forEach((s) => seen.add(s)));
		const screen = render(Harness, { items: [image('A1')], hosts: new TrustedImageHosts([]) });
		await expect.element(screen.getByText('Blocked: cdn.invalid')).toBeInTheDocument();
		observer.observe(document.body, { childList: true, subtree: true });
		await screen.getByRole('button', { name: 'Load A1 from cdn.invalid' }).click();
		// The test server has no proxy, so the load fails.
		await expect.element(screen.getByText('Image unavailable')).toBeInTheDocument();
		observer.disconnect();
		expect(post.mock.calls.map(([url, init]) => [url, init?.body])).toEqual([
			['/api/image', JSON.stringify({ url: 'https://cdn.invalid/A1.png' })]
		]);
		expect([...seen]).toEqual([
			`/api/image?url=${encodeURIComponent('https://cdn.invalid/A1.png')}`
		]);
	});

	it('retries every image of a host through the proxy once trust is saved, not before', async () => {
		let save!: (r: Response) => void;
		vi.spyOn(window, 'fetch').mockReturnValue(new Promise((r) => (save = r)));
		const screen = render(Harness, {
			items: [image('A1'), image('A2')],
			hosts: new TrustedImageHosts([])
		});
		await expect.element(screen.getByText('Blocked: cdn.invalid').nth(1)).toBeInTheDocument();
		await screen
			.getByRole('button', { name: 'Trust cdn.invalid and always load its images' })
			.first()
			.click();
		expect(sources()).toEqual([]);

		const seen = new Set<string | null>();
		const observer = new MutationObserver(() => sources().forEach((s) => seen.add(s)));
		observer.observe(document.body, { childList: true, subtree: true });
		save(new Response('{}'));
		await expect
			.poll(() => [...seen].sort())
			.toEqual(
				['A1', 'A2'].map(
					(id) => `/api/image?url=${encodeURIComponent(`https://cdn.invalid/${id}.png`)}`
				)
			);
		observer.disconnect();
	});
});
