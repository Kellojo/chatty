import '../../../routes/layout.css';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import type { BoardItem } from '$lib/boards/items.js';
import type { BoardOp } from '$lib/boards/ops.js';
import Canvas from './Canvas.svelte';
import { CanvasSession } from './canvas-session.svelte.js';
import { readItems } from './board-clipboard.js';

const item = (id: string, type: BoardItem['type'], over: Partial<BoardItem> = {}): BoardItem => ({
	id,
	type,
	parentId: null,
	x: 0,
	y: 0,
	w: 200,
	h: 150,
	rotation: 0,
	z: 1,
	props: { text: id, color: 'yellow' },
	html: null,
	createdBy: 'user',
	aiTurnId: null,
	version: 1,
	updatedAt: 0,
	...over
});
const items = [
	item('f1', 'frame', { x: -40, y: -40, w: 280, h: 230, z: 0, props: { title: 'Ideas' } }),
	item('n1', 'note', { parentId: 'f1' }),
	item('n2', 'note', { x: 300, y: 30, z: 2 })
];

/** The canvas on a fake server that saves nothing but records what it is asked. */
async function open(size: [number, number] = [1280, 800]) {
	await page.viewport(...size);
	const ops: BoardOp[] = [];
	const images: unknown[] = [];
	vi.spyOn(window, 'fetch').mockImplementation(async (url, init) => {
		const path = String(url);
		const body = init?.body ? JSON.parse(String(init.body)) : null;
		if (path.endsWith('/image')) {
			images.push(body);
			return new Response(new Blob(['x'], { type: 'image/png' }));
		}
		if (path.endsWith('/ops')) {
			ops.push(...body.ops);
			return Response.json({ version: 1, items: [], deleted: [], created: [] });
		}
		return new Response('{}', { status: 404 });
	});
	const session = new CanvasSession();
	const id = `menu-${Math.random()}`;
	const screen = render(Canvas, {
		conversationId: 'c1',
		initialBoard: { id, conversationId: 'c1', version: 1, preset: 'blank', items },
		session
	});
	await expect.poll(() => session.viewport).toBeDefined();
	const el = (itemId: string) => document.querySelector<HTMLElement>(`[data-item-id="${itemId}"]`)!;
	const rightClick = (itemId: string) =>
		userEvent.click(el(itemId), { button: 'right', position: { x: 30, y: 30 } });
	const choose = (name: string | RegExp) => screen.getByRole('menuitem', { name }).click();
	return { screen, session, ops, images, el, rightClick, choose };
}

afterEach(() => vi.restoreAllMocks());

describe('canvas right-click menu', () => {
	it('exports the item, or the whole board from an empty spot', async () => {
		const saved: string[] = [];
		vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
			this: HTMLAnchorElement
		) {
			saved.push(this.download);
		});
		const { session, images, rightClick, choose } = await open();
		await rightClick('n2');
		expect(session.chips.map((c) => c.id)).toEqual(['n2']);
		await choose('Export as image');
		await expect.poll(() => saved).toEqual(['n2.png']);

		await userEvent.click(page.getByRole('application'), {
			button: 'right',
			position: { x: 200, y: 700 }
		});
		await choose('Export board as image');
		await expect.poll(() => saved).toEqual(['n2.png', 'Canvas.png']);
		expect(images).toEqual([{ theme: 'light', items: ['n2'] }, { theme: 'light' }]);
		expect(session.chips).toEqual([]);
	});

	it('edits text with the focus in the note, and puts items in a new frame', async () => {
		const { ops, el, rightClick, choose } = await open();
		await rightClick('n2');
		await choose(/^Edit text/);
		await expect.poll(() => el('n2').contains(document.activeElement)).toBe(true);
		await new Promise((r) => setTimeout(r, 200));
		expect(document.activeElement?.closest('[contenteditable]')).not.toBeNull();
		await userEvent.keyboard('{Escape}');

		await rightClick('n2');
		await choose('Put in a frame');
		await expect.poll(() => ops.some((o) => o.op === 'add' && o.type === 'frame')).toBe(true);
		const frame = ops.find((o) => o.op === 'add')!;
		expect(ops).toContainEqual({ op: 'update', id: 'n2', parentId: (frame as { id: string }).id });
	});

	it('double-click edits a note, and leaving it unchanged just stops editing', async () => {
		const { ops, el } = await open();
		await userEvent.dblClick(el('n2'), { position: { x: 30, y: 30 } });
		await expect.poll(() => el('n2').querySelector('[role="textbox"]')).not.toBeNull();
		await userEvent.keyboard('{Escape}');
		await expect.poll(() => el('n2').querySelector('[role="textbox"]')).toBeNull();
		expect(ops).toEqual([]);
	});

	it('copies a frame with its contents and pastes them as new items', async () => {
		const { ops, rightClick, choose, screen } = await open();
		let data: DataTransfer | null = null;
		const grab = (e: ClipboardEvent) => (data = e.clipboardData);
		let copied: ReturnType<typeof readItems> = null;
		const after = (e: ClipboardEvent) => (copied = readItems(e.clipboardData));
		document.addEventListener('copy', grab);
		window.addEventListener('copy', after);
		await screen.getByText('Ideas').click({ button: 'right' });
		await choose(/^Copy Ctrl|^Copy ⌘/);
		document.removeEventListener('copy', grab);
		window.removeEventListener('copy', after);
		expect(data).not.toBeNull();
		expect(copied!.items.map((i) => i.id)).toEqual(['f1', 'n1']);

		const clipboardData = new DataTransfer();
		clipboardData.setData('application/x-chatty-board-items', JSON.stringify(copied));
		document.body.dispatchEvent(
			new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })
		);
		await expect.poll(() => ops.length).toBe(2);
		const [frame, note] = ops as Array<Extract<BoardOp, { op: 'add' }>>;
		expect([frame.type, note.type]).toEqual(['frame', 'note']);
		expect(note.parentId).toBe(frame.id);
		expect(frame.id).not.toBe('f1');
		await rightClick('n2'); // The board still works afterwards.
	});

	it('changes nothing on phones, but still exports', async () => {
		const { screen, session, rightClick } = await open([390, 844]);
		await rightClick('n2');
		await expect.element(screen.getByRole('menuitem', { name: 'Export as image' })).toBeVisible();
		for (const name of [/^Cut/, /^Delete/, /^Edit/, /^Bring/])
			expect(screen.getByRole('menuitem', { name }).query()).toBeNull();
		expect(session.chips).toEqual([]);
	});
});
