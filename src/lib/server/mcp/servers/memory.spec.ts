import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.resetModules();
process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';
process.env.MEMORY_VOLUME = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-chat-mem-mcp-'));

const { createMemoryServer } = await import('./memory.js');
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
const { createMCPClient } = await import('@ai-sdk/mcp');
const { getDb } = await import('../../db/index.js');

const userCtx = { userId: 'u1', role: 'user', workspaceDir: null, documentsDir: '' };
const adminCtx = { userId: 'admin1', role: 'admin', workspaceDir: null, documentsDir: '' };

type Ctx = typeof userCtx;

async function callTool(ctx: Ctx, name: string, args: Record<string, unknown>) {
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	const server = createMemoryServer(ctx);
	await server.connect(serverTransport);
	const client = await createMCPClient({ transport: clientTransport, maxRetries: 0 });
	try {
		const tools = await client.tools();
		const tool = tools[name] as unknown as {
			execute: (input: unknown, opts: unknown) => Promise<unknown>;
		};
		return await tool.execute(args, { toolCallId: 't1', messages: [] });
	} finally {
		await client.close();
		await server.close();
	}
}

function resultText(res: unknown): string {
	const r = res as { content?: Array<{ type: string; text?: string }> };
	return r.content?.[0]?.text ?? '';
}

function isError(res: unknown): boolean {
	return (res as { isError?: boolean }).isError === true;
}

describe('memory server round trip', () => {
	it('create → read → list → update → search → delete', async () => {
		const created = await callTool(userCtx, 'create_concept', {
			path: 'projects/rocket.md',
			title: 'Rocket',
			type: 'project',
			description: 'rocket project',
			tags: ['space', 'quixotic'],
			body: 'The rocket runs on chamomile fuel'
		});
		expect(isError(created)).toBe(false);
		expect(resultText(created)).toBe('created projects/rocket.md');

		const read = await callTool(userCtx, 'read_concept', { path: 'projects/rocket.md' });
		expect(isError(read)).toBe(false);
		const concept = JSON.parse(resultText(read)) as {
			path: string;
			scope: string;
			frontmatter: { title: string; type: string; tags: string[] };
			body: string;
		};
		expect(concept.path).toBe('projects/rocket.md');
		expect(concept.scope).toBe('user');
		expect(concept.frontmatter.title).toBe('Rocket');
		expect(concept.frontmatter.type).toBe('project');
		expect(concept.frontmatter.tags).toEqual(['space', 'quixotic']);
		expect(concept.body).toContain('chamomile fuel');

		const listed = await callTool(userCtx, 'list_concepts', {});
		expect(JSON.parse(resultText(listed))).toContainEqual(
			expect.objectContaining({ path: 'projects/rocket.md', title: 'Rocket' })
		);
		const listedPrefix = await callTool(userCtx, 'list_concepts', { prefix: 'projects' });
		expect(
			(JSON.parse(resultText(listedPrefix)) as Array<{ path: string }>).map((c) => c.path)
		).toEqual(['projects/rocket.md']);

		const updated = await callTool(userCtx, 'update_concept', {
			path: 'projects/rocket.md',
			body: 'upgraded chamomile thrusters'
		});
		expect(resultText(updated)).toBe('updated projects/rocket.md');
		const reread = await callTool(userCtx, 'read_concept', { path: 'projects/rocket.md' });
		const rereadConcept = JSON.parse(resultText(reread)) as {
			frontmatter: { title: string; tags: string[] };
			body: string;
		};
		expect(rereadConcept.body).toContain('upgraded chamomile thrusters');
		expect(rereadConcept.frontmatter.title).toBe('Rocket');
		expect(rereadConcept.frontmatter.tags).toEqual(['space', 'quixotic']);

		const byBody = await callTool(userCtx, 'search_memory', { query: 'chamomile' });
		const bodyHits = JSON.parse(resultText(byBody)) as Array<{ path: string; scope: string }>;
		expect(bodyHits.map((h) => h.path)).toContain('projects/rocket.md');
		expect(bodyHits[0].scope).toBe('user:u1');

		const byTag = await callTool(userCtx, 'search_memory', { query: 'quixotic' });
		const tagHits = JSON.parse(resultText(byTag)) as Array<{ path: string }>;
		expect(tagHits.map((h) => h.path)).toContain('projects/rocket.md');

		const deleted = await callTool(userCtx, 'delete_concept', { path: 'projects/rocket.md' });
		expect(resultText(deleted)).toBe('deleted projects/rocket.md');
		const gone = await callTool(userCtx, 'read_concept', { path: 'projects/rocket.md' });
		expect(isError(gone)).toBe(true);
		expect(resultText(gone)).toContain('concept not found');
	});
});

describe('memory server errors', () => {
	it('rejects create on an existing path', async () => {
		await callTool(userCtx, 'create_concept', {
			path: 'dup.md',
			title: 'Dup',
			body: 'first'
		});
		const res = await callTool(userCtx, 'create_concept', {
			path: 'dup.md',
			title: 'Dup',
			body: 'second'
		});
		expect(isError(res)).toBe(true);
		expect(resultText(res)).toContain('concept already exists');
	});

	it('rejects update and delete on a missing concept', async () => {
		const updated = await callTool(userCtx, 'update_concept', {
			path: 'missing.md',
			body: 'x'
		});
		expect(isError(updated)).toBe(true);
		expect(resultText(updated)).toContain('concept not found');
		const deleted = await callTool(userCtx, 'delete_concept', { path: 'missing.md' });
		expect(isError(deleted)).toBe(true);
		expect(resultText(deleted)).toContain('concept not found');
	});

	it('rejects invalid concept paths', async () => {
		for (const tool of ['create_concept', 'read_concept', 'delete_concept']) {
			const args: Record<string, unknown> = { path: '../x.md' };
			if (tool === 'create_concept') Object.assign(args, { title: 'X', body: 'x' });
			const res = await callTool(userCtx, tool, args);
			expect(isError(res)).toBe(true);
			expect(resultText(res)).toContain('invalid concept path');
		}
	});

	it('rejects an empty search query', async () => {
		const res = await callTool(userCtx, 'search_memory', { query: '   ' });
		expect(isError(res)).toBe(true);
	});
});

describe('shared scope', () => {
	it('rejects shared writes for non-admin users', async () => {
		const created = await callTool(userCtx, 'create_concept', {
			path: 'team/values.md',
			title: 'Values',
			body: 'x',
			scope: 'shared'
		});
		expect(isError(created)).toBe(true);
		expect(resultText(created)).toContain('shared bundle requires admin role');

		const updated = await callTool(userCtx, 'update_concept', {
			path: 'team/values.md',
			body: 'x',
			scope: 'shared'
		});
		expect(isError(updated)).toBe(true);
		const deleted = await callTool(userCtx, 'delete_concept', {
			path: 'team/values.md',
			scope: 'shared'
		});
		expect(isError(deleted)).toBe(true);
	});

	it('allows admins to write shared concepts and everyone to read them', async () => {
		const created = await callTool(adminCtx, 'create_concept', {
			path: 'team/values.md',
			title: 'Values',
			tags: ['culture'],
			body: 'shared zelda marker',
			scope: 'shared'
		});
		expect(isError(created)).toBe(false);
		expect(resultText(created)).toBe('created team/values.md');

		const read = await callTool(userCtx, 'read_concept', {
			path: 'team/values.md',
			scope: 'shared'
		});
		expect(isError(read)).toBe(false);
		const concept = JSON.parse(resultText(read)) as { scope: string; body: string };
		expect(concept.scope).toBe('shared');
		expect(concept.body).toContain('shared zelda marker');

		const listed = await callTool(userCtx, 'list_concepts', { scope: 'shared' });
		expect(JSON.parse(resultText(listed))).toContainEqual(
			expect.objectContaining({ path: 'team/values.md' })
		);
	});

	it('search_memory spans user and shared scopes', async () => {
		await callTool(userCtx, 'create_concept', {
			path: 'personal/zelda.md',
			title: 'Zelda',
			body: 'personal zelda notes'
		});
		const res = await callTool(userCtx, 'search_memory', { query: 'zelda' });
		const hits = JSON.parse(resultText(res)) as Array<{ path: string; scope: string }>;
		const byPath = new Map(hits.map((h) => [h.path, h.scope]));
		expect(byPath.get('personal/zelda.md')).toBe('user:u1');
		expect(byPath.get('team/values.md')).toBe('shared');
	});
});

function widgetItem(res: unknown): Record<string, unknown> {
	const r = res as { content?: Array<{ type: string; text?: string }> };
	return JSON.parse(r.content?.[1]?.text ?? 'null') as Record<string, unknown>;
}

describe('memory widget items', () => {
	it('returns a ```memory widget item with each write', async () => {
		const created = await callTool(userCtx, 'create_concept', {
			path: 'people/maria',
			title: 'Maria',
			body: '# Maria\n\nMy **sister**, lives in [[places/valencia.md|Valencia]]. Uses snake_case.'
		});
		expect(widgetItem(created)).toEqual({
			action: 'created',
			path: 'people/maria.md',
			scope: 'user',
			title: 'Maria',
			snippet: 'Maria My sister, lives in Valencia. Uses snake_case.'
		});

		const updated = await callTool(userCtx, 'update_concept', {
			path: 'people/maria.md',
			description: 'Your sister in Valencia'
		});
		expect(widgetItem(updated)).toMatchObject({
			action: 'updated',
			title: 'Maria',
			snippet: 'Your sister in Valencia'
		});

		const deleted = await callTool(userCtx, 'delete_concept', { path: 'people/maria.md' });
		expect(widgetItem(deleted)).toMatchObject({ action: 'deleted', path: 'people/maria.md' });
	});

	it('mentions the Memory card in the write tool descriptions', async () => {
		const { createMemoryServer: create } = await import('./memory.js');
		const server = create(userCtx) as unknown as {
			_registeredTools: Record<string, { description?: string }>;
		};
		expect(server._registeredTools.create_concept.description).toContain('Memory()');
		expect(server._registeredTools.update_concept.description).toContain('Memory card');
	});
});

describe('memory views', () => {
	it('counts search hits and reads per concept, split by chat and agent run', async () => {
		const db = getDb();
		db.prepare(
			`INSERT OR IGNORE INTO "user" (id, name, email, emailVerified, createdAt, updatedAt, role)
			 VALUES ('viewer1', 'Viewer', 'viewer@example.com', 0, 0, 0, 'user')`
		).run();
		const ctx = { ...userCtx, userId: 'viewer1' };
		await callTool(ctx, 'create_concept', {
			path: 'notes/zephyr.md',
			title: 'Zephyr',
			body: 'zephyrine weather notes'
		});

		await callTool(ctx, 'search_memory', { query: 'zephyrine' });
		await callTool(ctx, 'search_memory', { query: 'zephyrine' });
		await callTool(ctx, 'read_concept', { path: 'notes/zephyr.md' });
		await callTool({ ...ctx, agentRunId: 'run1' } as Ctx, 'read_concept', {
			path: 'notes/zephyr.md'
		});
		// Writes and misses are not views.
		await callTool(ctx, 'read_concept', { path: 'notes/missing.md' });

		const rows = db
			.prepare(
				`SELECT scope, concept_path, via, search_hits, reads FROM memory_views
				 WHERE user_id = 'viewer1' ORDER BY via`
			)
			.all();
		expect(rows).toEqual([
			{ scope: 'user', concept_path: 'notes/zephyr.md', via: 'agent', search_hits: 0, reads: 1 },
			{ scope: 'user', concept_path: 'notes/zephyr.md', via: 'chat', search_hits: 2, reads: 1 }
		]);
	});
});

describe('memory agent note limits', () => {
	const agentCtx = { ...userCtx, userId: 'shape1', author: 'system', agentRunId: 'run1' } as Ctx;
	const personCtx = { ...userCtx, userId: 'shape1' };
	const longBody = 'fact '.repeat(600);

	it('refuses an over-long note from a built-in memory agent, saying why', async () => {
		const res = await callTool(agentCtx, 'create_concept', {
			path: 'notes/long.md',
			title: 'Long',
			description: 'Shipped in da8a460c.',
			tags: ['v0.0.49'],
			body: longBody
		});
		expect(isError(res)).toBe(true);
		const message = resultText(res);
		expect(message).toContain('commit hash');
		expect(message).toContain('v0.0.49');
		expect(message).toContain('body is');
		const read = await callTool(personCtx, 'read_concept', { path: 'notes/long.md' });
		expect(isError(read)).toBe(true);
	});

	it('leaves notes people write alone', async () => {
		const res = await callTool(personCtx, 'create_concept', {
			path: 'notes/recipe.md',
			title: 'Recipe',
			body: longBody
		});
		expect(isError(res)).toBe(false);
	});

	it('lets an agent make small fixes to an over-long note, but not make it longer', async () => {
		const tagsOnly = await callTool(agentCtx, 'update_concept', {
			path: 'notes/recipe.md',
			tags: ['cooking']
		});
		expect(isError(tagsOnly)).toBe(false);
		const longer = await callTool(agentCtx, 'update_concept', {
			path: 'notes/recipe.md',
			body: `${longBody} more`
		});
		expect(isError(longer)).toBe(true);
		expect(resultText(longer)).toContain('body is');
		const shorter = await callTool(agentCtx, 'update_concept', {
			path: 'notes/recipe.md',
			body: longBody.slice(10)
		});
		expect(isError(shorter)).toBe(false);
	});

	it('refiles an over-long legacy note once the agent shortens it', async () => {
		await callTool(personCtx, 'create_concept', {
			path: 'misc/sourdough.md',
			title: 'Sourdough starter',
			body: longBody
		});
		const asIs = await callTool(agentCtx, 'create_concept', {
			path: 'recipes/sourdough.md',
			title: 'Sourdough starter',
			body: longBody
		});
		expect(isError(asIs)).toBe(true);
		expect(resultText(asIs)).toContain('body is');
		const moved = await callTool(agentCtx, 'create_concept', {
			path: 'recipes/sourdough.md',
			title: 'Sourdough starter',
			body: 'Fed daily, 1:1:1.'
		});
		expect(isError(moved)).toBe(false);
		const texts = (moved as { content: Array<{ text?: string }> }).content.map((c) => c.text);
		expect(texts[2]).toContain('misc/sourdough.md');
		expect(texts[2]).toContain('delete_concept this note');
		const removed = await callTool(agentCtx, 'delete_concept', { path: 'misc/sourdough.md' });
		expect(isError(removed)).toBe(false);
	});

	it('lets an agent edit a legacy note with bad metadata, but not add to the problems', async () => {
		await callTool(personCtx, 'create_concept', {
			path: 'notes/legacy.md',
			title: 'Legacy',
			description: 'Shipped in v0.0.49 (da8a460c).',
			tags: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'v0.0.49'],
			body: 'A fact.'
		});
		const bodyOnly = await callTool(agentCtx, 'update_concept', {
			path: 'notes/legacy.md',
			body: 'A fact, reworded.'
		});
		expect(isError(bodyOnly)).toBe(false);
		const moreTags = await callTool(agentCtx, 'update_concept', {
			path: 'notes/legacy.md',
			tags: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'v0.0.49', 'pr-22']
		});
		expect(isError(moreTags)).toBe(true);
		expect(resultText(moreTags)).toContain('9 tags');
		expect(resultText(moreTags)).toContain('pr-22');
		const fixed = await callTool(agentCtx, 'update_concept', {
			path: 'notes/legacy.md',
			description: 'A legacy note.',
			tags: ['legacy']
		});
		expect(isError(fixed)).toBe(false);
	});
});

describe('similar notes on create', () => {
	const ctx = { ...userCtx, userId: 'similar1' };

	it('names existing notes that overlap a new one, but not unrelated ones', async () => {
		await callTool(ctx, 'create_concept', {
			path: 'projects/marmalade-app.md',
			title: 'Marmalade app',
			description: 'The user’s marmalade tracking app.',
			body: 'Tracks jars.'
		});
		const dup = await callTool(ctx, 'create_concept', {
			path: 'projects/marmalade-tracker.md',
			title: 'Marmalade tracker',
			body: 'Tracks jars too.'
		});
		const texts = (dup as { content: Array<{ text?: string }> }).content.map((c) => c.text);
		expect(texts[0]).toBe('created projects/marmalade-tracker.md');
		expect(texts[2]).toContain('projects/marmalade-app.md ("Marmalade app")');
		expect(texts[2]).not.toContain('projects/marmalade-tracker.md');
		// A chat model is only told, not sent to merge and delete.
		expect(texts[2]).toContain('mention it to the user');
		expect(texts[2]).not.toContain('delete_concept');

		const unrelated = await callTool(ctx, 'create_concept', {
			path: 'people/zebulon.md',
			title: 'Zebulon',
			body: 'A friend.'
		});
		expect((unrelated as { content: unknown[] }).content).toHaveLength(2);
	});

	it('ignores a word most of the bundle’s titles share', async () => {
		const appCtx = { ...userCtx, userId: 'similar2' };
		for (const [slug, title] of [
			['voice', 'Quillboard voice mode'],
			['search', 'Quillboard web search'],
			['palette', 'Quillboard command palette']
		]) {
			await callTool(appCtx, 'create_concept', { path: `projects/${slug}.md`, title, body: 'x' });
		}
		const res = await callTool(appCtx, 'create_concept', {
			path: 'projects/onboarding.md',
			title: 'Quillboard onboarding',
			body: 'x'
		});
		expect((res as { content: unknown[] }).content).toHaveLength(2);
	});

	it('gives no hint for notes that only share common words', async () => {
		await callTool(ctx, 'create_concept', {
			path: 'preferences/coffee.md',
			title: 'How the user takes coffee',
			description: 'The user and their coffee.',
			body: 'Black.'
		});
		const res = await callTool(ctx, 'create_concept', {
			path: 'preferences/tea.md',
			title: 'How the user brews tea',
			body: 'Green.'
		});
		expect((res as { content: unknown[] }).content).toHaveLength(2);
	});
});

describe('memorySnippet', () => {
	it('prefers the description and truncates long text', async () => {
		const { memorySnippet } = await import('./memory.js');
		expect(memorySnippet(' Short note ', 'body')).toBe('Short note');
		const long = memorySnippet(undefined, 'word '.repeat(80));
		expect(long.length).toBeLessThanOrEqual(160);
		expect(long.endsWith('…')).toBe(true);
	});
});

describe('remember_preference', () => {
	const ctxFor = (userId: string) => ({ ...userCtx, userId });
	const seedUser = (userId: string) =>
		getDb()
			.prepare(
				`INSERT OR IGNORE INTO "user" (id, email, name, "emailVerified", "createdAt", "updatedAt", role)
				 VALUES (?, ?, 'P', 0, 0, 0, 'user')`
			)
			.run(userId, `${userId}@x.y`);
	async function body(userId: string): Promise<string> {
		const read = await callTool(ctxFor(userId), 'read_concept', { path: 'user/preferences.md' });
		return (JSON.parse(resultText(read)) as { body: string }).body.trim();
	}

	it('creates the note, then adds lines and skips one already saved', async () => {
		const first = await callTool(ctxFor('pref1'), 'remember_preference', {
			preference: 'Use metric units.'
		});
		expect(isError(first)).toBe(false);
		expect(widgetItem(first)).toMatchObject({
			action: 'created',
			path: 'user/preferences.md',
			snippet: 'Use metric units.'
		});
		const second = await callTool(ctxFor('pref1'), 'remember_preference', {
			preference: '- No   emojis'
		});
		expect(widgetItem(second)).toMatchObject({ action: 'updated', snippet: 'No emojis' });
		const again = await callTool(ctxFor('pref1'), 'remember_preference', {
			preference: 'use metric units'
		});
		expect(resultText(again)).toContain('already saved');
		expect(await body('pref1')).toBe('- Use metric units.\n- No emojis');
	});

	it('replaces the one line it names, in place', async () => {
		await callTool(ctxFor('pref2'), 'remember_preference', { preference: 'Use imperial units.' });
		await callTool(ctxFor('pref2'), 'remember_preference', { preference: 'No emojis.' });
		const swapped = await callTool(ctxFor('pref2'), 'remember_preference', {
			preference: 'Use metric units.',
			replaces: 'IMPERIAL'
		});
		expect(isError(swapped)).toBe(false);
		expect(await body('pref2')).toBe('- Use metric units.\n- No emojis.');

		const missing = await callTool(ctxFor('pref2'), 'remember_preference', {
			preference: 'Short answers.',
			replaces: 'verbose'
		});
		expect(isError(missing)).toBe(true);
		expect(resultText(missing)).toContain('no saved line contains');
	});

	it('refuses when the note would outgrow what chats get', async () => {
		// Seven lines of ~193 characters: about 1,350 of the 1,500.
		for (let i = 0; i < 7; i++) {
			await callTool(ctxFor('pref3'), 'remember_preference', {
				preference: `Preference number ${i} ${'x'.repeat(170)}`
			});
		}
		const full = await callTool(ctxFor('pref3'), 'remember_preference', {
			preference: `One more ${'y'.repeat(170)}`
		});
		expect(isError(full)).toBe(true);
		expect(resultText(full)).toContain('note is full');
		expect((await body('pref3')).length).toBeLessThanOrEqual(1500);
	});

	it('leaves a private note alone', async () => {
		await callTool(ctxFor('pref4'), 'remember_preference', { preference: 'No emojis.' });
		const { setConceptPathsPrivate } = await import('../../memory/bundle.js');
		seedUser('pref4');
		await setConceptPathsPrivate(getDb(), 'user', 'pref4', ['user/preferences.md'], true, {
			author: 'user:pref4',
			userId: 'pref4'
		});
		const res = await callTool(ctxFor('pref4'), 'remember_preference', {
			preference: 'Short answers.'
		});
		expect(isError(res)).toBe(true);
		expect(resultText(res)).toContain("can't be changed from this chat");
	});

	it('refuses under strict memory privacy and in private chats', async () => {
		const db = getDb();
		const { setUserSetting } = await import('../../db/repo/user-settings.js');
		const { createConversation } = await import('../../db/repo/conversations.js');
		seedUser('pref5');
		setUserSetting(db, 'pref5', 'strictMemoryPrivacy', true);
		const strict = await callTool(ctxFor('pref5'), 'remember_preference', {
			preference: 'No emojis.'
		});
		expect(isError(strict)).toBe(true);

		seedUser('pref6');
		const chat = createConversation(db, 'pref6', { private: true });
		const res = await callTool(
			{ ...ctxFor('pref6'), conversationId: chat.id } as Ctx,
			'remember_preference',
			{
				preference: 'No emojis.'
			}
		);
		expect(isError(res)).toBe(true);
		expect(resultText(res)).toContain('this chat is private');
	});
});
