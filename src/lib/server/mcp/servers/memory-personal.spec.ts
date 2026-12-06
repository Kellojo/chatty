import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.resetModules();
process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';
process.env.MEMORY_VOLUME = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-chat-mem-personal-mcp-'));

// The automatic check finds health details wherever an allergy is mentioned.
vi.doMock('../../privacy/classify.js', async (importOriginal) => ({
	...(await importOriginal<typeof import('../../privacy/classify.js')>()),
	classifySensitive: async (_db: unknown, text: string) => (/allerg/i.test(text) ? ['health'] : [])
}));

const { createMemoryServer } = await import('./memory.js');
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
const { createMCPClient } = await import('@ai-sdk/mcp');
const { getDb } = await import('../../db/index.js');
const { readConcept, writeConcept } = await import('../../memory/bundle.js');
const { createConversation } = await import('../../db/repo/conversations.js');
const { TurnPrivacy } = await import('../../privacy/taint.js');

type Ctx = Parameters<typeof createMemoryServer>[0];

/** A built-in memory agent's public pass: untrusted, writing as 'system'. */
function memoryAgent(userId: string): Ctx {
	getDb()
		.prepare(
			`INSERT OR IGNORE INTO "user" (id, email, name, "emailVerified", "createdAt", "updatedAt", role)
			 VALUES (?, ?, ?, 0, 0, 0, 'user')`
		)
		.run(userId, `${userId}@example.com`, userId);
	return { userId, role: 'user', workspaceDir: null, documentsDir: '', author: 'system' };
}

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
		return (await tool.execute(args, { toolCallId: 't1', messages: [] })) as {
			content: Array<{ type: string; text: string }>;
			isError?: boolean;
		};
	} finally {
		await client.close();
		await server.close();
	}
}

const note = (pathName: string, body: string) => ({
	path: pathName,
	title: 'Larder',
	description: 'A recipe app.',
	tags: ['recipes'],
	body
});

describe('memory agents: personal details outside the profile', () => {
	it('refuses a project note that would turn private', async () => {
		const ctx = memoryAgent('pd-1');
		const res = await callTool(
			ctx,
			'create_concept',
			note('projects/larder.md', 'Planner skips shellfish: Jonas is allergic.')
		);
		expect(res.isError).toBe(true);
		expect(res.content[0].text).toMatch(/user\/profile\.md.*user\/profile-<topic>\.md/);
		expect(await readConcept('user', 'pd-1', 'projects/larder.md')).toBeNull();
	});

	it('takes the note once the details move to the profile', async () => {
		const ctx = memoryAgent('pd-6');
		const refused = await callTool(
			ctx,
			'create_concept',
			note('projects/larder.md', 'Planner skips shellfish: Jonas is allergic.')
		);
		expect(refused.isError).toBe(true);
		await callTool(ctx, 'create_concept', {
			...note('user/profile.md', 'Partner Jonas is allergic to shellfish.'),
			title: 'User profile'
		});
		const res = await callTool(
			ctx,
			'create_concept',
			note('projects/larder.md', "Planner respects the household's needs, see [[user/profile.md]].")
		);
		expect(res.isError).toBeFalsy();
		const saved = await readConcept('user', 'pd-6', 'projects/larder.md');
		expect(saved?.frontmatter.private).toBeFalsy();
	});

	it('lets a people/ note turn private on update', async () => {
		const ctx = memoryAgent('pd-7');
		await callTool(ctx, 'create_concept', {
			...note('people/sam.md', 'A colleague.'),
			title: 'Sam'
		});
		const res = await callTool(ctx, 'update_concept', {
			path: 'people/sam.md',
			body: 'A colleague. Allergic to nuts.'
		});
		expect(res.isError).toBeFalsy();
		expect((await readConcept('user', 'pd-7', 'people/sam.md'))?.frontmatter.private).toBe(true);
	});

	it('takes a project note without personal details', async () => {
		const ctx = memoryAgent('pd-8');
		const res = await callTool(ctx, 'create_concept', note('projects/larder.md', 'Recipe app.'));
		expect(res.isError).toBeFalsy();
		expect(
			(await readConcept('user', 'pd-8', 'projects/larder.md'))?.frontmatter.private
		).toBeFalsy();
	});

	it('points a memory agent at a sibling note when the path is taken', async () => {
		const ctx = memoryAgent('pd-9');
		await callTool(ctx, 'create_concept', note('projects/larder.md', 'Recipe app.'));
		const res = await callTool(ctx, 'create_concept', note('projects/larder.md', 'Recipe app.'));
		expect(res.isError).toBe(true);
		expect(res.content[0].text).toMatch(/concept already exists\. .*projects\/larder-details\.md/);
		await callTool(ctx, 'create_concept', {
			...note('user/profile.md', 'Lives in Leeds.'),
			title: 'User profile'
		});
		const personal = await callTool(ctx, 'create_concept', {
			...note('user/profile.md', 'Lives in Leeds.'),
			title: 'User profile'
		});
		expect(personal.content[0].text).toMatch(/user\/profile-household\.md/);
	});

	it('tells the private pass to leave notes it cannot see alone', async () => {
		const pub = memoryAgent('pd-10');
		await callTool(pub, 'create_concept', note('projects/larder.md', 'Recipe app.'));
		const db = getDb();
		const conversation = createConversation(db, 'pd-10', { title: 't', private: true });
		const privatePass: Ctx = {
			...pub,
			conversationId: conversation.id,
			trust: 'trusted',
			privateOnly: true,
			privacy: new TurnPrivacy(db, 'pd-10', {
				conversationId: conversation.id,
				trust: 'trusted',
				tainted: true
			})
		};
		const res = await callTool(privatePass, 'create_concept', note('projects/larder.md', 'x'));
		expect(res.isError).toBe(true);
		expect(res.content[0].text).toMatch(/public pass/);
		expect(res.content[0].text).not.toMatch(/sibling/);
	});

	it('lets the profile turn private', async () => {
		const ctx = memoryAgent('pd-2');
		const res = await callTool(ctx, 'create_concept', {
			...note('user/profile.md', 'Partner Jonas is allergic to shellfish.'),
			title: 'User profile'
		});
		expect(res.isError).toBeFalsy();
		const saved = await readConcept('user', 'pd-2', 'user/profile.md');
		expect(saved?.frontmatter.private).toBe(true);
	});

	it('refuses an update that would turn a public project note private', async () => {
		const ctx = memoryAgent('pd-3');
		await callTool(ctx, 'create_concept', note('projects/larder.md', 'Recipe app.'));
		const res = await callTool(ctx, 'update_concept', {
			path: 'projects/larder.md',
			body: 'Recipe app. Jonas is allergic to shellfish.'
		});
		expect(res.isError).toBe(true);
		const saved = await readConcept('user', 'pd-3', 'projects/larder.md');
		expect(saved?.body.trim()).toBe('Recipe app.');
		expect(saved?.frontmatter.private).toBeFalsy();
	});

	it('leaves notes people write alone', async () => {
		const ctx = { ...memoryAgent('pd-4'), author: 'user:pd-4' };
		const res = await callTool(
			ctx,
			'create_concept',
			note('projects/larder.md', 'Jonas is allergic to shellfish.')
		);
		expect(res.isError).toBeFalsy();
		const saved = await readConcept('user', 'pd-4', 'projects/larder.md');
		expect(saved?.frontmatter.private).toBe(true);
	});

	it('still updates a note that is private already', async () => {
		const ctx = memoryAgent('pd-5');
		await writeConcept(
			getDb(),
			'user',
			'pd-5',
			'projects/larder.md',
			{
				frontmatter: {
					title: 'Larder',
					private: true,
					privateReason: 'Marked private automatically: looks like health'
				},
				body: 'Jonas is allergic.'
			},
			{ author: 'system', userId: 'pd-5' }
		);
		// A public pass can't see it, so it answers as missing (not refused).
		const res = await callTool(ctx, 'update_concept', {
			path: 'projects/larder.md',
			body: 'Jonas is allergic to shellfish.'
		});
		expect(res.content[0].text).toMatch(/not found/);
	});
});
