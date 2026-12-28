import { describe, expect, it } from 'vitest';
import type { BoardItem } from '$lib/boards/items.js';
import { FRAME_LABEL_SPACE } from '$lib/boards/geometry.js';
import { MAX_BOARD_SIDE, boardRenderDocument, itemsToRender, renderBounds } from './render.js';

const item = (patch: Partial<BoardItem> & Pick<BoardItem, 'id' | 'type'>): BoardItem => ({
	parentId: null,
	x: 0,
	y: 0,
	w: 100,
	h: 100,
	rotation: 0,
	z: 0,
	props: {},
	html: null,
	createdBy: 'ai',
	aiTurnId: null,
	version: 1,
	updatedAt: 0,
	...patch
});

const board = [
	item({ id: 'n2', type: 'note', parentId: 'f2', z: 5 }),
	item({ id: 'f1', type: 'frame', x: 0, y: 0, w: 800, h: 600, z: 1 }),
	item({ id: 'f2', type: 'frame', parentId: 'f1', x: 20, y: 40, w: 300, h: 200, z: 2 }),
	item({ id: 'n1', type: 'note', parentId: 'f1', z: 3 }),
	item({ id: 'out', type: 'text', x: 2000, y: 0, z: 4 })
];

describe('itemsToRender', () => {
	it('takes the whole board, a frame with everything nested in it, or one item', () => {
		expect(itemsToRender(board)?.map((i) => i.id)).toEqual(board.map((i) => i.id));
		expect(
			itemsToRender(board, ['f1'])
				?.map((i) => i.id)
				.sort()
		).toEqual(['f1', 'f2', 'n1', 'n2']);
		expect(itemsToRender(board, ['n1'])?.map((i) => i.id)).toEqual(['n1']);
		expect(itemsToRender(board, ['out', 'f2'])?.map((i) => i.id)).toEqual(['n2', 'f2', 'out']);
		expect(itemsToRender(board, ['n1', 'nope'])).toBeNull();
	});
});

describe('renderBounds', () => {
	it('pads the items and leaves room for frame titles and arrow points', () => {
		const b = renderBounds([
			item({ id: 'f', type: 'frame', x: 100, y: 100, w: 200, h: 100 }),
			item({
				id: 'a',
				type: 'arrow',
				x: 300,
				y: 200,
				props: {
					points: [
						[0, 0],
						[50, 80]
					]
				}
			})
		]);
		expect(b).toEqual({
			x: 100 - 24,
			y: 100 - FRAME_LABEL_SPACE - 24,
			w: 250 + 48,
			h: 180 + FRAME_LABEL_SPACE + 48
		});
	});
});

describe('boardRenderDocument', () => {
	const empty = new Map<string, string>();

	it('escapes text, draws frames below the rest, and embeds pages in sandboxed frames', () => {
		const doc = boardRenderDocument(
			[
				item({ id: 'n', type: 'note', z: 1, props: { text: '<b>hi</b> & "you"' } }),
				item({ id: 'f', type: 'frame', z: 9, props: { title: 'Day 1' } }),
				item({ id: 'p', type: 'html', z: 2, props: { title: 'Home' } })
			],
			{ theme: 'dark', pages: new Map([['p', '<h1 class="x">Hi</h1>']]), images: empty }
		);
		expect(doc.html).toContain('&lt;b&gt;hi&lt;/b&gt; &amp; &quot;you&quot;');
		expect(doc.html).not.toContain('<b>hi</b>');
		expect(doc.html.indexOf('Day 1')).toBeLessThan(doc.html.indexOf('&lt;b&gt;hi'));
		expect(doc.html).toContain(
			'<iframe sandbox="allow-scripts" srcdoc="&lt;h1 class=&quot;x&quot;&gt;Hi&lt;/h1&gt;"'
		);
		expect(doc.html).toContain('color-scheme:dark');
		expect(doc.scale).toBe(1);
	});

	it('scales large boards down to fit', () => {
		const doc = boardRenderDocument([item({ id: 't', type: 'text', w: 4000, h: 1000 })], {
			theme: 'light',
			pages: empty,
			images: empty
		});
		expect(Math.max(doc.width, doc.height)).toBeLessThanOrEqual(MAX_BOARD_SIDE);
		expect(doc.scale).toBeCloseTo(MAX_BOARD_SIDE / 4048);
		expect(doc.html).toContain(`transform:scale(${doc.scale})`);
	});

	it('draws image sources it is given and a placeholder otherwise', () => {
		const doc = boardRenderDocument(
			[
				item({ id: 'i1', type: 'image' }),
				item({ id: 'i2', type: 'image', props: { title: 'missing' } })
			],
			{ theme: 'light', pages: empty, images: new Map([['i1', 'data:image/png;base64,AAAA']]) }
		);
		expect(doc.html).toContain('src="data:image/png;base64,AAAA"');
		expect(doc.html).toContain('>missing</div>');
	});
});
