import { describe, expect, it, vi } from 'vitest';
import type { PreviewStreamEvent } from '$lib/coding-preview.js';

class FakeSocket extends EventTarget {
	readyState: number = WebSocket.OPEN;
	send = vi.fn();
	close = vi.fn((code = 1000) => {
		this.readyState = WebSocket.CLOSED;
		this.dispatchEvent(Object.assign(new Event('close'), { code, reason: '' }));
	});
}
const sockets: FakeSocket[] = [];

vi.mock('./client.js', () => ({
	connectT3: vi.fn(),
	openT3MediaSocket: vi.fn(async () => {
		const socket = new FakeSocket();
		sockets.push(socket);
		return socket;
	}),
	T3ClientError: class extends Error {}
}));
vi.mock('../crypto.js', () => ({ decryptSecret: () => 'token' }));
vi.mock('../db/repo/coding-conversations.js', () => ({
	getCodingConversationForUser: () => ({ environment_id: 'env1', thread_id: 't1' })
}));
vi.mock('../db/repo/coding-environments.js', () => ({
	getCodingEnvironment: () => ({ base_url: 'http://t3.test', token_enc: 'x', enabled: 1 })
}));
vi.mock('./tasks.js', () => ({ CodingTaskError: class extends Error {} }));

const {
	closeAllPreviewViewers,
	describeStreamClose,
	openPreviewViewer,
	parsePreviewTabs,
	parseStreamMessage,
	sanitizePreviewInput,
	sendPreviewInput
} = await import('./preview.js');

describe('parsePreviewTabs', () => {
	it('maps T3 preview sessions to tabs', () => {
		const tabs = parsePreviewTabs({
			serverEpoch: 'e1',
			revision: 3,
			sessions: [
				{
					threadId: 't1',
					tabId: 'tab-1',
					navStatus: { _tag: 'Success', url: 'http://localhost:5173/', title: 'App' },
					canGoBack: true,
					canGoForward: false,
					updatedAt: '2026-11-08T10:00:00Z'
				},
				{
					threadId: 't1',
					tabId: 'tab-2',
					navStatus: {
						_tag: 'LoadFailed',
						url: 'http://localhost:9999/',
						title: '',
						code: -102,
						description: 'Connection refused'
					},
					canGoBack: false,
					canGoForward: false
				},
				{ threadId: 't1', tabId: 'tab-3', navStatus: { _tag: 'Idle' } }
			]
		});
		expect(tabs).toEqual([
			{
				tabId: 'tab-1',
				url: 'http://localhost:5173/',
				title: 'App',
				status: 'ready',
				error: null,
				canGoBack: true,
				canGoForward: false
			},
			{
				tabId: 'tab-2',
				url: 'http://localhost:9999/',
				title: null,
				status: 'failed',
				error: 'Connection refused',
				canGoBack: false,
				canGoForward: false
			},
			{
				tabId: 'tab-3',
				url: null,
				title: null,
				status: 'idle',
				error: null,
				canGoBack: false,
				canGoForward: false
			}
		]);
	});

	it('skips malformed entries and tolerates junk', () => {
		expect(parsePreviewTabs(null)).toEqual([]);
		expect(parsePreviewTabs({ sessions: 'nope' })).toEqual([]);
		expect(parsePreviewTabs({ sessions: [null, { tabId: '' }, 5] })).toEqual([]);
	});
});

describe('sanitizePreviewInput', () => {
	it('keeps known fields of supported input', () => {
		expect(
			sanitizePreviewInput({
				type: 'mouse',
				action: 'down',
				x: 10,
				y: 20,
				button: 'left',
				buttons: 1,
				clickCount: 2,
				modifiers: 8,
				extra: 'dropped'
			})
		).toEqual({
			type: 'mouse',
			action: 'down',
			x: 10,
			y: 20,
			button: 'left',
			buttons: 1,
			clickCount: 2,
			modifiers: 8
		});
		expect(
			sanitizePreviewInput({ type: 'key', action: 'down', key: 'a', code: 'KeyA', text: 'a' })
		).toEqual({ type: 'key', action: 'down', key: 'a', code: 'KeyA', text: 'a', modifiers: 0 });
		expect(sanitizePreviewInput({ type: 'history', delta: -5 })).toEqual({
			type: 'history',
			delta: -1
		});
		expect(sanitizePreviewInput({ type: 'takeControl', id: 'x' })).toEqual({
			type: 'takeControl'
		});
	});

	it('only navigates to web URLs', () => {
		expect(sanitizePreviewInput({ type: 'navigate', url: 'https://example.com' })).toEqual({
			type: 'navigate',
			url: 'https://example.com'
		});
		expect(sanitizePreviewInput({ type: 'navigate', url: 'file:///etc/passwd' })).toBeNull();
		expect(sanitizePreviewInput({ type: 'navigate', url: 'javascript:alert(1)' })).toBeNull();
	});

	it('rejects unknown or malformed input', () => {
		expect(sanitizePreviewInput({ type: 'ack' })).toBeNull();
		expect(sanitizePreviewInput({ type: 'dialog', accept: true })).toBeNull();
		expect(sanitizePreviewInput({ type: 'mouse', action: 'down', x: 'a', y: 1 })).toBeNull();
		expect(sanitizePreviewInput({ type: 'mouse', action: 'drag', x: 1, y: 1 })).toBeNull();
		expect(
			sanitizePreviewInput({ type: 'mouse', action: 'up', x: 1, y: 1, modifiers: 99 })
		).toMatchObject({ modifiers: 0 });
		expect(sanitizePreviewInput([])).toBeNull();
		expect(sanitizePreviewInput('mouse')).toBeNull();
	});
});

describe('parseStreamMessage', () => {
	it('decodes viewport, control and popup state', () => {
		expect(parseStreamMessage('{"type":"viewport","width":1280,"height":800}')).toEqual({
			type: 'viewport',
			width: 1280,
			height: 800
		});
		expect(
			parseStreamMessage(
				'{"type":"control","canOperate":true,"controller":"agent","generation":2,"dialog":null}'
			)
		).toEqual({ type: 'control', canOperate: true, controller: 'agent' });
		expect(parseStreamMessage('{"type":"popup","tabId":"tab-9"}')).toEqual({
			type: 'popup',
			tabId: 'tab-9'
		});
	});

	it("decodes the agent's pointer", () => {
		expect(
			parseStreamMessage('{"type":"pointer","phase":"click","x":12.5,"y":0,"sequence":3}')
		).toEqual({ type: 'pointer', phase: 'click', x: 12.5, y: 0, sequence: 3 });
		expect(
			parseStreamMessage('{"type":"pointer","phase":"drag","x":1,"y":1,"sequence":3}')
		).toBeNull();
		expect(parseStreamMessage('{"type":"pointer","phase":"move","x":1}')).toBeNull();
	});

	it('drops other kinds and junk', () => {
		expect(parseStreamMessage('{"type":"clipboard","text":"x"}')).toBeNull();
		expect(parseStreamMessage('{"type":"control","controller":"root"}')).toBeNull();
		expect(parseStreamMessage('{"type":"viewport","width":0,"height":10}')).toBeNull();
		expect(parseStreamMessage('not json')).toBeNull();
	});
});

describe('describeStreamClose', () => {
	it('explains why the stream ended', () => {
		expect(describeStreamClose(4404, 'tab closed').reason).toBe('gone');
		expect(describeStreamClose(1012, 'reconnect').reason).toBe('restart');
		expect(describeStreamClose(1006, '').reason).toBe('error');
		const setup = describeStreamClose(
			4503,
			JSON.stringify({ need: 'sandbox', command: 't3 setup-browser' })
		);
		expect(setup.reason).toBe('unavailable');
		expect(setup.message).toContain('`t3 setup-browser`');
		expect(describeStreamClose(4503, 'garbled').message).not.toContain('`');
	});
});

describe('closeAllPreviewViewers', () => {
	it('ends every open viewer once and closes its socket', async () => {
		const events: PreviewStreamEvent[][] = [[], []];
		const size = { maxWidth: 800, maxHeight: 600 };
		const viewers = await Promise.all(
			events.map((list, i) =>
				openPreviewViewer({} as never, 'u1', 'c1', `tab-${i}`, size, {
					onFrame: () => {},
					onEvent: (event) => list.push(event)
				})
			)
		);

		closeAllPreviewViewers();

		for (const list of events) {
			expect(list).toEqual([
				{ type: 'end', reason: 'restart', message: 'The server is restarting' }
			]);
		}
		for (const socket of sockets) expect(socket.close).toHaveBeenCalledWith(1000);
		expect(sendPreviewInput('u1', 'c1', viewers[0].id, [{ type: 'reload' }])).toBe(false);
	});
});

describe('openPreviewViewer', () => {
	const size = { maxWidth: 800, maxHeight: 600 };
	const handlers = { onFrame: () => {}, onEvent: () => {} };
	const open = (tab: string) => openPreviewViewer({} as never, 'u1', 'c1', tab, size, handlers);

	it('holds the per-user limit across concurrent opens', async () => {
		const results = await Promise.allSettled([1, 2, 3, 4, 5].map((i) => open(`tab-${i}`)));
		expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(4);
		expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
		closeAllPreviewViewers();
	});

	it("acknowledges T3's empty timing message without passing it on as a frame", async () => {
		const frames: Uint8Array[] = [];
		await openPreviewViewer({} as never, 'u1', 'c1', 'tab-1', size, {
			onFrame: (jpeg) => frames.push(jpeg),
			onEvent: () => {}
		});
		const socket = sockets.at(-1)!;
		const receive = (data: ArrayBuffer) =>
			socket.dispatchEvent(Object.assign(new Event('message'), { data }));
		receive(new ArrayBuffer(0));
		expect(frames).toHaveLength(0);
		expect(socket.send).toHaveBeenCalledExactlyOnceWith('{"type":"ack"}');
		receive(new Uint8Array([1, 2]).buffer);
		expect(frames).toEqual([new Uint8Array([1, 2])]);
		closeAllPreviewViewers();
	});

	it('frees the slot when the socket fails to open', async () => {
		const { openT3MediaSocket } = await import('./client.js');
		vi.mocked(openT3MediaSocket).mockRejectedValueOnce(new Error('refused'));
		await expect(open('tab-x')).rejects.toThrow();
		const results = await Promise.allSettled([1, 2, 3, 4].map((i) => open(`tab-${i}`)));
		expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
		closeAllPreviewViewers();
	});
});
