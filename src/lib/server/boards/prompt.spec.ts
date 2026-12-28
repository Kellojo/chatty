import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openDatabase, type Db } from '../db/index.js';
import { createConversation } from '../db/repo/conversations.js';
import { ensureBoard } from './repo.js';
import { applyOps } from './service.js';
import { codingTurnContext } from '../t3/turn-context.js';
import {
	boardPromptSection,
	CANVAS_WHEN,
	selectedBoardItems,
	selectionPromptBlock,
	selectionSummary
} from './prompt.js';

vi.mock('../events/bus.js', () => ({ publishServerEvent: vi.fn() }));

describe('boardPromptSection', () => {
	it('names the canvas tools, the whiteboard rule and the layout rules', () => {
		const section = boardPromptSection('blank');
		expect(section).toContain(CANVAS_WHEN);
		expect(section).toContain(
			'Use the canvas_* tools for it, and whiteboard tools only when the user names their whiteboard app or a whiteboard board.'
		);
		expect(section).toMatch(/Omit x, y, w and h/);
		expect(section).toMatch(/side by side in one frame/);
		expect(section).toMatch(/canvas_set_html .*self-contained.*under 30 KB/s);
		expect(section).toMatch(/Call canvas_get_board before large edits/);
	});

	it('adds the preset lines, and none for an unknown preset', () => {
		expect(boardPromptSection('design')).toMatch(/390 px .*1280 px/);
		expect(boardPromptSection('trip')).toMatch(/one frame per day/);
		expect(boardPromptSection('brainstorm')).toMatch(/many short notes/);
		expect(boardPromptSection('nope')).toBe(boardPromptSection('blank'));
	});
});

describe('selection', () => {
	let db: Db;
	let conversationId: string;

	beforeEach(() => {
		db = openDatabase(':memory:');
		db.prepare(
			`INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt, role) VALUES ('u1', 'u', 'u@x.y', 0, 0, 0, 'user')`
		).run();
		conversationId = createConversation(db, 'u1', { title: 'c' }).id;
		const board = ensureBoard(db, conversationId);
		applyOps(
			db,
			'u1',
			board.id,
			[
				{
					op: 'add',
					id: 'page3',
					type: 'html',
					x: 0,
					y: 0,
					props: { title: 'B · Social first' },
					html: '<p>v1</p>'
				},
				{ op: 'setHtml', id: 'page3', html: '<p>v2</p>' },
				{ op: 'add', id: 'n7', type: 'note', x: 500, y: 0, props: { text: 'Keep it short\nmore' } }
			],
			{ kind: 'user' }
		);
	});

	it('keeps the order sent, drops unknown and duplicate ids', () => {
		const items = selectedBoardItems(db, conversationId, {
			selected: ['n7', 'gone', 'page3', 'n7']
		});
		expect(items.map((i) => i.id)).toEqual(['n7', 'page3']);
	});

	it('is empty without a context, a selection or a board', () => {
		expect(selectedBoardItems(db, conversationId, undefined)).toEqual([]);
		expect(selectedBoardItems(db, conversationId, { selected: [] })).toEqual([]);
		const other = createConversation(db, 'u1', { title: 'no board' }).id;
		expect(selectedBoardItems(db, other, { selected: ['n7'] })).toEqual([]);
	});

	it('formats the prompt block, the coding line and the summary', () => {
		const items = selectedBoardItems(db, conversationId, { selected: ['page3', 'n7'] });
		expect(selectionPromptBlock(items)).toBe(
			'Canvas selection: page3 (html) "B · Social first", html v2; n7 (note) "Keep it short"'
		);
		const coding = codingTurnContext({
			conversationId,
			first: false,
			hasCanvas: true,
			selected: items
		}).split('\n');
		expect(coding[0]).toContain(`conversation_id "${conversationId}"`);
		expect(coding[1]).toBe(
			'[Canvas selection: page3 "B · Social first" (html, v2), n7 "Keep it short" (note)]'
		);
		expect(selectionSummary(items)).toEqual({
			selected: 2,
			labels: ['B · Social first', 'Keep it short']
		});
	});

	it('formats nothing for an empty selection', () => {
		expect(selectionPromptBlock([])).toBe('');
		expect(selectionSummary([])).toBeUndefined();
	});
});
