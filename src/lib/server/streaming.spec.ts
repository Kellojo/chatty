import { describe, expect, it } from 'vitest';
import { orStream } from './streaming.js';

describe('orStream', () => {
	it('hands over a value that is ready in time', async () => {
		expect(await orStream(Promise.resolve('tools'))).toEqual({ value: 'tools' });
	});

	it('hands over the promise when the work takes longer', async () => {
		let finish: (value: string) => void = () => {};
		const { value } = await orStream(new Promise<string>((r) => (finish = r)), 5);
		expect(value).toBeInstanceOf(Promise);
		finish('late tools');
		expect(await value).toBe('late tools');
	});

	it('fails the load when the work fails in time', async () => {
		await expect(orStream(Promise.reject(new Error('no')))).rejects.toThrow('no');
	});
});
