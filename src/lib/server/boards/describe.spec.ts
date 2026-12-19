import { describe, expect, it } from 'vitest';
import type { BoardItem, BoardItemType } from '$lib/boards/items.js';
import { describeBoard, describeItem } from './describe.js';

function item(id: string, type: BoardItemType, extra: Partial<BoardItem> = {}): BoardItem {
	return {
		id,
		type,
		parentId: null,
		x: 0.4,
		y: 10.6,
		w: 200,
		h: 150,
		rotation: 0,
		z: 0,
		props: {},
		html: null,
		createdBy: 'user',
		aiTurnId: null,
		version: 1,
		updatedAt: 0,
		...extra
	};
}

const board = { version: 3, preset: 'blank' };

describe('describeItem', () => {
	it('rounds the rect and only names non-default props', () => {
		expect(
			describeItem(item('n1', 'note', { props: { text: 'Hi\nthere', color: 'yellow' } }))
		).toBe('n1 note "Hi there" @0,11 200x150');
		expect(
			describeItem(item('n2', 'note', { props: { text: '', color: 'pink' }, aiTurnId: 't' }))
		).toBe('n2 note pink (empty) @0,11 200x150 · AI');
	});

	it('shows html versions and arrow points in board coordinates', () => {
		const page = item('p', 'html', {
			props: { title: 'Home' },
			parentId: 'f',
			html: { versionId: 'v', n: 2, count: 3, summary: 'darker' }
		});
		expect(describeItem(page)).toBe('p html "Home" @0,11 200x150 in f · v2 of 3: darker');
		const arrow = item('a', 'arrow', {
			x: 100,
			y: 100,
			props: {
				points: [
					[0, 0],
					[50, 20]
				],
				label: ''
			}
		});
		expect(describeItem(arrow)).toBe('a arrow @100,100 200x150 points 100,100 → 150,120');
	});
});

describe('describeBoard', () => {
	it('lists frames with their items, the selection and the view', () => {
		const items = [
			item('loose', 'note', { y: 900 }),
			item('f', 'frame', { props: { title: 'Ideas' }, w: 600, h: 400 }),
			item('c', 'note', { parentId: 'f', props: { text: 'inside' } })
		];
		const out = describeBoard(board, items, {
			selected: ['c', 'gone'],
			viewport: { x: 0, y: 0, w: 1440, h: 900 }
		});
		expect(out).toBe(
			[
				'Canvas: 3 items (version 3)',
				"User's view: @0,0 1440x900",
				'Selected: c (note), gone (gone)',
				'f frame "Ideas" @0,11 600x400 — 1 item',
				'  c note "inside" @0,11 200x150 in f',
				'loose note (empty) @0,900 200x150'
			].join('\n')
		);
		expect(describeBoard(board, items, { frame: 'f' })!.split('\n')).toHaveLength(3);
		expect(describeBoard(board, items, { frame: 'loose' })).toBeNull();
		expect(describeBoard(board, [])).toContain('(empty');
	});

	it('summarises past the item cap', () => {
		const items = Array.from({ length: 160 }, (_, i) =>
			item(`n${i}`, i % 2 ? 'note' : 'text', { y: i })
		);
		const lines = describeBoard(board, items)!.split('\n');
		expect(lines).toHaveLength(1 + 150 + 1);
		expect(lines.at(-1)).toMatch(/^…and 10 more \(5 \w+s, 5 \w+s\)/);
	});
});
