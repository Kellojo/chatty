import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.resetModules();
process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';

type Item = Record<string, unknown>;
let items: Record<string, Item[]>;
const conn = {
	call: vi.fn(async (tag: string, { threadId, itemId }: { threadId: string; itemId?: string }) =>
		tag === 'orchestration.getTurnItem'
			? { item: items[threadId]?.find((i) => i.id === itemId) ?? null }
			: { thread: { id: threadId }, turnItems: items[threadId] }
	)
};
const env = { id: 'e1' };
vi.doMock('./files.js', () => ({ taskOnT3: () => ({ env, threadId: 'task' }) }));
vi.doMock('./pool.js', () => ({
	withT3Connection: (_env: unknown, fn: (c: typeof conn) => unknown) => fn(conn)
}));
const fetchThreadImage = vi.fn();
vi.doMock('./assets.js', () => ({ fetchThreadImage }));

const { readCodingSubagentActivity, readCodingStepImage } = await import('./subagent-activity.js');
const sharp = (await import('sharp')).default;

const step = (id: string, ordinal: number, extra: Item): Item => ({
	id,
	ordinal,
	runId: null,
	status: 'completed',
	completedAt: '2026-12-22T20:40:00.000Z',
	...extra
});
const read = (id: string, ordinal: number, path: string, extra: Item = {}) =>
	step(id, ordinal, {
		type: 'dynamic_tool',
		toolName: 'Read',
		input: { file_path: path },
		...extra
	});

beforeEach(() => {
	fetchThreadImage.mockReset();
	items = {
		task: [
			{ id: 'call', type: 'subagent', status: 'running', childThreadId: 'child' },
			read('own', 1, 'C:\\secret\\task.png')
		],
		child: [
			read('two', 3, 'C:\\shots\\two.jpg', { viewedImagePath: 'C:\\shots\\two.jpg' }),
			read('one', 1, 'C:\\shots\\one.png'),
			read('code', 2, 'C:\\repo\\main.ts'),
			read('gone', 4, 'C:\\shots\\gone.png', { status: 'failed' }),
			read('soon', 5, 'C:\\shots\\soon.png', { status: 'running' }),
			step('run', 6, {
				type: 'command_execution',
				input: 'S=/tmp/x\ncd "C:/my game" && pnpm shots',
				status: 'running'
			})
		]
	};
});

const image = (id: string, thumb = false) =>
	readCodingStepImage(null as never, 'u1', 'chat', 'call', id, thumb);

describe('readCodingSubagentActivity', () => {
	it('lists the images it saw in order, and its latest steps in words', async () => {
		const activity = await readCodingSubagentActivity(null as never, 'u1', 'chat', 'call');
		expect(activity.images.map((i) => [i.id, i.name])).toEqual([
			['one', 'one.png'],
			['two', 'two.jpg']
		]);
		expect(activity.images[0]).toMatchObject({
			url: '/api/coding/tasks/chat/subagent/image?call=call&step=one',
			at: Date.parse('2026-12-22T20:40:00.000Z')
		});
		expect(activity.steps).toBe(6);
		expect(activity.recent.at(-1)).toEqual('pnpm shots');
	});
});

describe('readCodingStepImage', () => {
	it('serves the file the step opened, and a smaller copy', async () => {
		const bytes = await sharp({
			create: { width: 1600, height: 900, channels: 3, background: '#246' }
		})
			.png()
			.toBuffer();
		fetchThreadImage.mockResolvedValue({ contentType: 'image/png', bytes });
		expect(await image('two')).toMatchObject({ contentType: 'image/png' });
		expect(fetchThreadImage).toHaveBeenCalledWith(env, 'task', 'C:\\shots\\two.jpg');
		const thumb = await image('two', true);
		expect(thumb.contentType).toBe('image/webp');
		expect((await sharp(thumb.bytes).metadata()).width).toBe(960);
	});

	it('sends the original when it cannot be shrunk', async () => {
		const broken = { contentType: 'image/png', bytes: new Uint8Array([1, 2, 3]) };
		fetchThreadImage.mockResolvedValue(broken);
		expect(await image('two', true)).toBe(broken);
	});

	it("serves the task's own steps without a subagent", async () => {
		fetchThreadImage.mockResolvedValue({ contentType: 'image/png', bytes: new Uint8Array() });
		const own = (step: string) =>
			readCodingStepImage(null as never, 'u1', 'chat', null, step, false);
		await own('own');
		expect(fetchThreadImage).toHaveBeenCalledWith(env, 'task', 'C:\\secret\\task.png');
		await expect(own('two')).rejects.toMatchObject({ status: 404 });
	});

	it("refuses other files and steps outside the subagent's thread", async () => {
		await expect(image('code')).rejects.toMatchObject({ status: 404 });
		await expect(image('own')).rejects.toMatchObject({ status: 404 });
		expect(fetchThreadImage).not.toHaveBeenCalled();
	});
});
