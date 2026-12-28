import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.resetModules();
process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';

const { getDb, closeDb } = await import('../db/index.js');
const { createConversation } = await import('../db/repo/conversations.js');
const { ensureBoard, getItemHtml, listBoardItems } = await import('./repo.js');
const { applyOps } = await import('./service.js');
const { AGENT_OUTPUT_FRAME, MAX_PROJECTED_PER_TURN, projectHtmlPage } =
	await import('./projection.js');
type BoardRow = import('./repo.js').BoardRow;
type ProjectedPage = import('./projection.js').ProjectedPage;

const USER = 'u1';
let board: BoardRow;

beforeEach(() => {
	closeDb();
	const db = getDb();
	db.prepare(
		'INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt, role) VALUES (?, ?, ?, 0, 0, 0, ?)'
	).run(USER, 'A', 'a@example.com', 'user');
	board = ensureBoard(db, createConversation(db, USER, { title: 'c' }).id);
});

const page = (
	renderId: string,
	title = 'Settings',
	turnId: string | null = 'm1'
): ProjectedPage => ({
	renderId,
	title,
	html: `<!doctype html><p>${renderId}</p>`,
	height: 400,
	turnId
});
const project = (p: ProjectedPage) => projectHtmlPage(getDb(), USER, board, p);
const items = () => listBoardItems(getDb(), board.id);

describe('projectHtmlPage', () => {
	it('puts a page in the Agent output frame as an AI change of the turn', () => {
		expect(project(page('call-1'))).toBe('added');
		const frame = items().find((i) => i.id === AGENT_OUTPUT_FRAME)!;
		expect(frame.props.title).toBe('Agent output');
		const html = items().find((i) => i.type === 'html')!;
		expect(html).toMatchObject({ parentId: AGENT_OUTPUT_FRAME, createdBy: 'ai', aiTurnId: 'm1' });
		expect(html.props.title).toBe('Settings');
		expect(getItemHtml(getDb(), board.id, html.id)!.content).toContain('call-1');
	});

	it('places each render once, and a re-render under the same title as a new version', () => {
		project(page('call-1'));
		expect(project(page('call-1'))).toBe('known');
		expect(project(page('call-2'))).toBe('versioned');
		expect(project(page('call-3', 'Home'))).toBe('added');
		const pages = items().filter((i) => i.type === 'html');
		expect(pages.map((p) => [p.props.title, p.html?.count])).toEqual([
			['Settings', 2],
			['Home', 1]
		]);
	});

	it('gives a page its whole height, and grows it for a taller render', () => {
		project(page('call-1'));
		const html = () => items().find((i) => i.type === 'html')!;
		expect(html()).toMatchObject({ w: 730, h: 436 });
		project({ ...page('call-2'), height: 900 });
		expect(html().h).toBe(936);
		const frame = items().find((i) => i.id === AGENT_OUTPUT_FRAME)!;
		expect(frame.y + frame.h).toBeGreaterThanOrEqual(html().y + 936);
	});

	it('leaves the frame out once the user deleted it, and never versions a user page', () => {
		project(page('call-1'));
		const db = getDb();
		applyOps(db, USER, board.id, [{ op: 'delete', id: AGENT_OUTPUT_FRAME }], { kind: 'user' });
		const userPage = applyOps(
			db,
			USER,
			board.id,
			[{ op: 'add', type: 'html', x: 0, y: 2000, props: { title: 'Mine' }, html: '<p>x</p>' }],
			{ kind: 'user' }
		).created[0];
		expect(project(page('call-2', 'Mine'))).toBe('added');
		const added = items().find(
			(i) => i.type === 'html' && i.props.title === 'Mine' && i.id !== userPage
		)!;
		expect(added.parentId).toBeNull();
		expect(items().some((i) => i.id === AGENT_OUTPUT_FRAME)).toBe(false);
		expect(items().find((i) => i.id === userPage)!.html!.count).toBe(1);
	});

	it('adds at most the per-turn limit, counting the rest on one note', () => {
		for (let i = 0; i < MAX_PROJECTED_PER_TURN + 2; i++) project(page(`call-${i}`, `Page ${i}`));
		expect(items().filter((i) => i.type === 'html')).toHaveLength(MAX_PROJECTED_PER_TURN);
		const notes = items().filter((i) => i.type === 'note');
		expect(notes).toHaveLength(1);
		expect(notes[0].props.text).toMatch(/^2 more pages from this coding turn are only in the chat/);
		// The next turn starts counting again.
		expect(project(page('next', 'Fresh', 'm2'))).toBe('added');
	});

	it('counts a page too large for the canvas instead of adding it', () => {
		expect(project({ ...page('big'), html: null })).toBe('left-out');
		expect(items().filter((i) => i.type === 'html')).toHaveLength(0);
		expect(items().find((i) => i.type === 'note')!.props.text).toMatch(/^1 more page from/);
	});
});
