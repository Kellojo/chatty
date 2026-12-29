import { describe, expect, it, vi } from 'vitest';
import { pagePicture, type PictureKey } from './page-pictures.js';

const key = (itemId: string): PictureKey => ({
	boardId: 'b1',
	itemId,
	version: 1,
	width: 390,
	height: 640,
	theme: 'light',
	size: 'small'
});

describe('pagePicture', () => {
	it('renders a page once for simultaneous and later requests', async () => {
		const render = vi.fn(async () => Buffer.from('a'));
		await Promise.all([pagePicture(key('once'), render), pagePicture(key('once'), render)]);
		await pagePicture(key('once'), render);
		expect(render).toHaveBeenCalledTimes(1);
		await pagePicture({ ...key('once'), version: 2 }, render);
		expect(render).toHaveBeenCalledTimes(2);
	});

	it('tries again after a failure', async () => {
		await expect(
			pagePicture(key('fails'), () => Promise.reject(new Error('no browser')))
		).rejects.toThrow('no browser');
		await expect(pagePicture(key('fails'), async () => Buffer.from('b'))).resolves.toEqual(
			Buffer.from('b')
		);
	});

	it('renders at most three at once', async () => {
		let running = 0;
		let most = 0;
		const render = async () => {
			most = Math.max(most, ++running);
			await new Promise((r) => setTimeout(r, 5));
			running--;
			return Buffer.from('c');
		};
		await Promise.all(Array.from({ length: 10 }, (_, i) => pagePicture(key(`many${i}`), render)));
		expect(most).toBe(3);
	});
});
