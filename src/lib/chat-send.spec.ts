import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseSkillCommand, uploadAttachments } from './chat-send.js';

describe('parseSkillCommand', () => {
	it('leaves ordinary text alone', () => {
		expect(parseSkillCommand('hello there')).toEqual({ text: 'hello there' });
	});

	it('splits off a leading skill command', () => {
		expect(parseSkillCommand('/skill pdf-tools summarize this')).toEqual({
			text: 'summarize this',
			skill: 'pdf-tools'
		});
	});

	it('fills in a prompt when only the command is given', () => {
		expect(parseSkillCommand('/skill pdf-tools')).toEqual({
			text: 'Use the pdf-tools skill.',
			skill: 'pdf-tools'
		});
	});
});

describe('uploadAttachments', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	const files = (n: number) =>
		Array.from(
			{ length: n },
			(_, i) => new File([`body ${i}`], `f${i}.txt`, { type: 'text/plain' })
		);

	/** Answers each upload once released, in any order; records how many ran at once. */
	function stubUploads(fail?: (name: string) => boolean) {
		const pending: Array<() => void> = [];
		let running = 0;
		const stats = { peak: 0, calls: 0 };
		vi.stubGlobal(
			'fetch',
			vi.fn(async (_url: string, init: RequestInit) => {
				const file = (init.body as FormData).get('file') as File;
				stats.calls++;
				running++;
				stats.peak = Math.max(stats.peak, running);
				await new Promise<void>((resolve) => pending.push(resolve));
				running--;
				if (fail?.(file.name))
					return new Response(JSON.stringify({ message: `${file.name} rejected` }), {
						status: 400
					});
				return new Response(
					JSON.stringify({
						attachment: { id: `id-${file.name}`, mime: file.type, name: file.name }
					})
				);
			})
		);
		/** Releases the waiting uploads (newest or oldest first) until none are left. */
		const drain = async (order: 'newest' | 'oldest') => {
			for (;;) {
				await new Promise((r) => setTimeout(r, 0));
				const release = order === 'newest' ? pending.pop() : pending.shift();
				if (!release) return;
				release();
			}
		};
		return { stats, drain };
	}

	it('uploads a few files at once and keeps their order', async () => {
		const { stats, drain } = stubUploads();
		const result = uploadAttachments('c1', files(5));
		await drain('newest');
		const parts = await result;
		expect(parts.map((p) => p.filename)).toEqual([
			'f0.txt',
			'f1.txt',
			'f2.txt',
			'f3.txt',
			'f4.txt'
		]);
		expect(parts[0]).toEqual({
			type: 'file',
			url: '/api/conversations/c1/attachments/id-f0.txt',
			mediaType: 'text/plain',
			filename: 'f0.txt'
		});
		expect(stats.peak).toBe(3);
		expect(stats.calls).toBe(5);
	});

	it("rejects with the server's message and starts no further uploads", async () => {
		const { stats, drain } = stubUploads((name) => name === 'f1.txt');
		const result = uploadAttachments('c1', files(6));
		const settled = result.catch((e: Error) => e);
		await drain('oldest');
		const error = await settled;
		expect(error).toBeInstanceOf(Error);
		expect((error as Error).message).toBe('f1.txt rejected');
		expect(stats.calls).toBeLessThan(6);
	});

	it('returns nothing for no files', async () => {
		expect(await uploadAttachments('c1', [])).toEqual([]);
	});
});
