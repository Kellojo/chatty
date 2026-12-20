import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.resetModules();
process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';

const { getDb, closeDb } = await import('../db/index.js');
const { createConversation } = await import('../db/repo/conversations.js');
const { ensureBoard, getItemHtml, listBoardItems } = await import('../boards/repo.js');
const { projectRender, wantsProjection } = await import('./board-projection.js');
type RenderToProject = import('./board-projection.js').RenderToProject;

const USER = 'u1';
let conversationId: string;

beforeEach(() => {
	closeDb();
	const db = getDb();
	db.prepare(
		'INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt, role) VALUES (?, ?, ?, 0, 0, 0, ?)'
	).run(USER, 'A', 'a@example.com', 'user');
	conversationId = createConversation(db, USER, { title: 'c' }).id;
});

const render = (over: Partial<RenderToProject> = {}): RenderToProject => ({
	part: {
		type: 'dynamic-tool',
		toolName: 'mcp__t3-code__html_render',
		toolCallId: 'call-1',
		state: 'output-available',
		input: { title: 'Home', height: 300, html: '<!doctype html><p>home page</p>' },
		output: { htmlRender: { title: 'Home', height: 300 } }
	},
	turnId: 'm1',
	runStartedAt: Date.now(),
	runFinished: false,
	...over
});

describe('wantsProjection', () => {
	it('waits while the chat has no canvas and the run goes on', () => {
		expect(wantsProjection(getDb(), conversationId, render())).toBe('later');
		expect(wantsProjection(getDb(), conversationId, render({ runFinished: true }))).toBe('no');
	});

	it('skips finished runs from before the canvas existed', () => {
		const board = ensureBoard(getDb(), conversationId, 'blank', 10_000);
		expect(
			wantsProjection(getDb(), conversationId, render({ runFinished: true, runStartedAt: 5_000 }))
		).toBe('no');
		expect(
			wantsProjection(
				getDb(),
				conversationId,
				render({ runFinished: true, runStartedAt: board.created_at + 1 })
			)
		).toBe('yes');
		expect(wantsProjection(getDb(), conversationId, render({ runStartedAt: 5_000 }))).toBe('yes');
	});
});

describe('projectRender', () => {
	it("puts the page on the canvas from the call's own HTML when T3 can't provide it", async () => {
		const board = ensureBoard(getDb(), conversationId);
		await projectRender(getDb(), USER, conversationId, render());
		const page = listBoardItems(getDb(), board.id).find((i) => i.type === 'html')!;
		expect(page.props.title).toBe('Home');
		const html = getItemHtml(getDb(), board.id, page.id)!.content;
		expect(html).toContain('home page');
		// With the theme bootstrap, as in the chat.
		expect(html).toContain('id="t3-theme"');
		expect(wantsProjection(getDb(), conversationId, render())).toBe('no');
	});
});
