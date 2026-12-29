import { describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import type { BoardItem, BoardSnapshot } from '$lib/boards/items.js';
import Canvas from './Canvas.svelte';
import { CanvasSession } from './canvas-session.svelte.js';

const base = {
	parentId: null,
	rotation: 0,
	html: null,
	createdBy: 'user',
	aiTurnId: null,
	version: 1,
	updatedAt: 0
} as const;
const items: BoardItem[] = [
	{
		...base,
		id: 'n1',
		type: 'note',
		x: 0,
		y: 0,
		w: 200,
		h: 150,
		z: 2,
		props: { text: 'Keep it short', color: 'yellow' }
	},
	{
		...base,
		id: 'f1',
		type: 'frame',
		x: -40,
		y: -40,
		w: 600,
		h: 400,
		z: 0,
		props: { title: 'Ideas' }
	},
	{
		...base,
		id: 'h1',
		type: 'html',
		x: 300,
		y: 0,
		w: 390,
		h: 640,
		z: 3,
		props: { title: 'Sign up' },
		html: { versionId: 'v', n: 2, summary: null, count: 2 },
		createdBy: 'ai',
		aiTurnId: 't1'
	}
];
const board: BoardSnapshot = { id: 'b1', conversationId: 'c1', version: 3, preset: 'blank', items };

describe('Canvas', () => {
	it('renders the board items, tools and keeps the session in sync', async () => {
		await page.viewport(1280, 800);
		const session = new CanvasSession();
		const screen = render(Canvas, { conversationId: 'c1', initialBoard: board, session });
		await expect
			.element(screen.getByRole('group', { name: 'Note: Keep it short' }))
			.toBeInTheDocument();
		await expect.element(screen.getByRole('toolbar', { name: 'Board tools' })).toBeInTheDocument();
		expect(document.querySelector('[data-item-id="h1"] iframe')?.getAttribute('src')).toBe(
			'/api/boards/b1/items/h1/html?v=2'
		);
		expect(session.turnHasChanges('t1')).toBe(true);
		expect(session.viewport).toBeDefined();

		// Clicking an item selects it and makes it a composer chip.
		const note = document.querySelector<HTMLElement>('[data-item-id="n1"]')!;
		const r = note.getBoundingClientRect();
		const opts = {
			bubbles: true,
			clientX: r.x + 20,
			clientY: r.y + 20,
			button: 0,
			pointerId: 1,
			pointerType: 'mouse'
		};
		note.dispatchEvent(new PointerEvent('pointerdown', opts));
		note.dispatchEvent(new PointerEvent('pointerup', opts));
		await expect.poll(() => session.chips.map((c) => c.id)).toEqual(['n1']);
		await expect.element(screen.getByRole('toolbar', { name: 'Item actions' })).toBeInTheDocument();

		session.deselect('n1');
		await expect.poll(() => session.chips.length).toBe(0);
	});

	it('shows pages when zoomed far out, and up to a screen outside the view', async () => {
		await page.viewport(1280, 800);
		localStorage.setItem('canvas-viewport:far', JSON.stringify({ x: 0, y: 0, z: 0.1 }));
		const at = (id: string, x: number): BoardItem => ({ ...items[2], id, x });
		// The view is 12800 board px wide at 10%.
		const pages = [at('in', 1000), at('near', 20_000), at('away', 30_000)];
		render(Canvas, {
			conversationId: 'c1',
			initialBoard: { ...board, id: 'far', items: pages },
			session: new CanvasSession()
		});
		const live = (id: string) => !!document.querySelector(`[data-item-id="${id}"] iframe`);
		await expect.poll(() => live('in') && live('near')).toBe(true);
		expect(live('away')).toBe(false);
	});

	it('shows pictures instead of live pages on a zoomed-out board on phones', async () => {
		await page.viewport(390, 844);
		localStorage.setItem('canvas-viewport:many', JSON.stringify({ x: 0, y: 0, z: 0.1 }));
		// The view is 3900 x 8440 board px at 10%.
		const grid = (prefix: string, count: number, x: number): BoardItem[] =>
			Array.from({ length: count }, (_, i) => ({
				...items[2],
				id: `${prefix}${i}`,
				x: x + (i % 4) * 900,
				y: Math.floor(i / 4) * 1200
			}));
		render(Canvas, {
			conversationId: 'c1',
			initialBoard: {
				...board,
				id: 'many',
				items: [...grid('in', 20, 100), ...grid('out', 8, 4100)]
			},
			session: new CanvasSession()
		});
		await expect
			.poll(() => document.querySelectorAll('[data-item-id^="in"] img[src*="/picture?v=2"]').length)
			.toBe(20);
		expect(document.querySelectorAll('[data-item-id] iframe').length).toBe(0);
	});

	it.each([
		[390, 0.1, '?w=240'],
		[390, 0.3, '?w=480'],
		[390, 0.5, '?w=800'],
		[390, 1, '?w=1280'],
		[1280, 0.1, '']
	])('loads images on a %i px wide screen at zoom %f with "%s"', async (width, z, query) => {
		await page.viewport(width, 844);
		const id = `img-${width}-${z}`;
		localStorage.setItem(`canvas-viewport:${id}`, JSON.stringify({ x: 0, y: 0, z }));
		const image: BoardItem = {
			...items[0],
			id: 'i1',
			type: 'image',
			props: { attachmentId: 'a1' }
		};
		render(Canvas, {
			conversationId: 'c1',
			initialBoard: { ...board, id, items: [image] },
			session: new CanvasSession()
		});
		await expect
			.poll(() => document.querySelector('[data-item-id="i1"] img')?.getAttribute('src'))
			.toBe(`/api/conversations/c1/attachments/a1${query}`);
	});

	it.each([
		[0.6, 0, 16],
		[0.7, 1, 15]
	])('at zoom %f, runs %i live pages on phones', async (z, live, pictures) => {
		await page.viewport(390, 844);
		const id = `some-${z}`;
		localStorage.setItem(`canvas-viewport:${id}`, JSON.stringify({ x: 0, y: 0, z }));
		const pages = Array.from({ length: 16 }, (_, i) => ({
			...items[2],
			id: `p${i}`,
			x: (i % 4) * 220,
			y: Math.floor(i / 4) * 200,
			w: 200,
			h: 180
		}));
		render(Canvas, {
			conversationId: 'c1',
			initialBoard: { ...board, id, items: pages },
			session: new CanvasSession()
		});
		await expect
			.poll(() => document.querySelectorAll('[data-item-id^="p"] iframe').length)
			.toBe(live);
		expect(
			document.querySelectorAll('[data-item-id^="p"]:not(:has(iframe)) img[src$="&large"]').length
		).toBe(pictures);
	});

	it.each([
		['mouse', 'mouse'],
		['a finger', 'touch']
	])('only pans and zooms on phones, dragging with %s', async (_, pointerType) => {
		await page.viewport(390, 844);
		const session = new CanvasSession();
		const screen = render(Canvas, { conversationId: 'c1', initialBoard: board, session });
		await expect.poll(() => session.viewport).toBeDefined();
		await expect.element(screen.getByRole('toolbar', { name: 'View' })).toBeInTheDocument();
		expect(screen.getByRole('toolbar', { name: 'Board tools' }).query()).toBeNull();
		expect(screen.getByRole('button', { name: /^Undo/ }).query()).toBeNull();
		expect(screen.getByRole('button', { name: /Switch version/ }).query()).toBeNull();

		// Dragging an item moves the camera, not the item, and selects nothing.
		const note = document.querySelector<HTMLElement>('[data-item-id="n1"]')!;
		const before = note.getBoundingClientRect();
		const left = note.style.left;
		const at = (dx: number, dy: number) => ({
			bubbles: true,
			cancelable: true,
			clientX: before.x + 10 + dx,
			clientY: before.y + 10 + dy,
			button: 0,
			pointerId: 1,
			pointerType
		});
		note.dispatchEvent(new PointerEvent('pointerdown', at(0, 0)));
		note.dispatchEvent(new PointerEvent('pointermove', at(40, 30)));
		note.dispatchEvent(new PointerEvent('pointerup', at(40, 30)));
		await expect.poll(() => Math.round(note.getBoundingClientRect().x - before.x)).toBe(40);
		expect(note.style.left).toBe(left);
		expect(session.chips).toEqual([]);

		// Neither double-tapping nor the keyboard edits or adds anything.
		note.dispatchEvent(new MouseEvent('dblclick', at(40, 30)));
		note.parentElement!.parentElement!.dispatchEvent(new MouseEvent('dblclick', at(0, 300)));
		for (const init of [{ key: 'a', ctrlKey: true }, { key: 'Delete' }, { key: 'n' }])
			document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }));
		await new Promise((r) => setTimeout(r, 50));
		expect(document.querySelector('[contenteditable="plaintext-only"]')).toBeNull();
		expect(document.querySelectorAll('[data-item-id]').length).toBe(items.length);
		expect(session.chips).toEqual([]);
	});
});
