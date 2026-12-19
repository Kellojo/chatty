import { describe, expect, it } from 'vitest';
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
});
