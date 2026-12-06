/**
 * Egress canary rows for the automatic chat check (chat-check.ts): a public
 * chat whose message or reply holds the canary turns private before the
 * canary reaches an untrusted provider through anything after the check.
 * The fake Decisions model (canary-harness.ts) says yes to any text holding
 * the canary. See canary.spec.ts for how the harness works.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';

const { getDb } = await import('../db/index.js');
const { createConversation } = await import('../db/repo/conversations.js');
const { handleChatRequest, ChatRequestError } = await import('../chat/service.js');
const { CANARY, setRole } = await import('./fixtures.js');
const { useCanaryServer, replies, decisionsHold } = await import('./canary-harness.js');
const { setPrivateDataEnabled } = await import('./feature.js');
const { resetChatChecks, settledChatCheck } = await import('./chat-check.js');
const { PRIVACY_NOTICE_PART } = await import('$lib/private-data.js');

const canary = useCanaryServer();
const { recorded, trustedSaw, expectNoLeak, drain } = canary;
let fx: typeof canary.fx;
beforeEach(() => {
	fx = canary.fx;
	const db = getDb();
	setPrivateDataEnabled(db, true);
	setRole(db, 'decisions', fx.trusted);
	// Background jobs prefer these roles: a public chat would send them there.
	setRole(db, 'title', fx.untrusted);
	setRole(db, 'compaction', fx.untrusted);
	resetChatChecks();
});

function publicChat(model: { providerId: string; modelId: string }) {
	return createConversation(getDb(), fx.userId, { title: '', ...model, private: false });
}

function chatRow(id: string) {
	return getDb()
		.prepare('SELECT title, private, private_reason FROM conversations WHERE id = ?')
		.get(id) as { title: string; private: number; private_reason: string | null };
}

const send = (conversationId: string, text: string, id = 'm-1') =>
	handleChatRequest(fx.userId, {
		conversationId,
		message: { id, role: 'user', parts: [{ type: 'text', text }] }
	});

function messagesOf(conversationId: string) {
	return (
		getDb()
			.prepare(
				'SELECT id, role, status, error, parts FROM messages WHERE conversation_id = ? ORDER BY rowid'
			)
			.all(conversationId) as {
			id: string;
			role: string;
			status: string;
			error: string | null;
			parts: string;
		}[]
	).map((m) => ({ ...m, parts: JSON.parse(m.parts) as { type: string; data?: unknown }[] }));
}

/** Resolves with the turn's response, or with 'waiting' while it still waits after `ms`. */
const raceTurn = (turn: Promise<Response>, ms = 1000) =>
	Promise.race([turn, new Promise<'waiting'>((r) => setTimeout(() => r('waiting'), ms))]);

/** Holds the fake Decisions model's answers until the returned function is called. */
function holdDecisions(): () => void {
	let release!: () => void;
	decisionsHold.until = new Promise<void>((r) => (release = r));
	return release;
}

const decisionsCalls = () => recorded.filter((r) => r.path.endsWith('/decisions'));

/** Lets the detached reply check and the jobs chained behind it finish. */
async function settle(conversationId: string) {
	await settledChatCheck(conversationId);
	await new Promise((r) => setTimeout(r, 100));
}

describe('egress canary: automatic chat check', () => {
	it('a private message on an untrusted model is refused before the model sees it', async () => {
		const c = publicChat(fx.untrusted);
		const error = await send(c.id, `My passport number is ${CANARY}`).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(ChatRequestError);
		expect((error as InstanceType<typeof ChatRequestError>).details).toMatchObject({
			code: 'private_data_detected'
		});
		expectNoLeak();
		const row = chatRow(c.id);
		expect(row.private).toBe(1);
		// The provisional title would have held the canary.
		expect(row.title).toMatch(/^Private chat/);
		expect(row.title).not.toContain(CANARY);
		// The message is kept, followed by a failed reply that shows in the chat where
		// it became private and why the turn stopped; regenerating it retries.
		const stored = messagesOf(c.id);
		expect(stored.map((m) => [m.role, m.status])).toEqual([
			['user', 'complete'],
			['assistant', 'failed']
		]);
		expect(stored[1].error).toMatch(/looks like private data/);
		expect(stored[1].parts).toEqual([
			expect.objectContaining({
				type: PRIVACY_NOTICE_PART,
				data: expect.objectContaining({ source: 'message' })
			})
		]);
	});

	it('regenerating the refused reply on a trusted model keeps the notice in the new reply', async () => {
		const c = publicChat(fx.untrusted);
		await send(c.id, `My passport number is ${CANARY}`).catch(() => undefined);
		const [user, refused] = messagesOf(c.id);
		getDb()
			.prepare('UPDATE conversations SET provider_id = ?, model_id = ? WHERE id = ?')
			.run(fx.trusted.providerId, fx.trusted.modelId, c.id);
		await drain(
			await handleChatRequest(fx.userId, {
				conversationId: c.id,
				message: { id: user.id, role: 'user', parts: user.parts as never },
				branchFrom: refused.id
			})
		);
		await settle(c.id);
		const now = messagesOf(c.id);
		// The refused reply is no version worth keeping: the new one replaces it.
		expect(now.map((m) => [m.role, m.status])).toEqual([
			['user', 'complete'],
			['assistant', 'complete']
		]);
		expect(now[1].parts[0]).toMatchObject({
			type: PRIVACY_NOTICE_PART,
			data: { source: 'message' }
		});
		expect(trustedSaw().some((r) => r.body.includes(CANARY))).toBe(true);
		expectNoLeak();
	});

	it('a retry of the refused message on a trusted model reaches it, unchecked again', async () => {
		const c = publicChat(fx.untrusted);
		await send(c.id, `My passport number is ${CANARY}`).catch(() => undefined);
		const checks = decisionsCalls().length;
		getDb()
			.prepare('UPDATE conversations SET provider_id = ?, model_id = ? WHERE id = ?')
			.run(fx.trusted.providerId, fx.trusted.modelId, c.id);
		await drain(await send(c.id, `My passport number is ${CANARY}`));
		await settle(c.id);
		expect(
			trustedSaw().some((r) => r.path.endsWith('/chat/completions') && r.body.includes(CANARY))
		).toBe(true);
		expect(decisionsCalls().length).toBe(checks);
		// Its first turn was refused, so this one still writes a real title, on a trusted model.
		expect(trustedSaw().filter((r) => r.body.includes('conversation title'))).not.toEqual([]);
		expectNoLeak();
	});

	it('a private message on a trusted model: the chat turns private, the title stays trusted', async () => {
		const c = publicChat(fx.trusted);
		await drain(await send(c.id, `Call me on ${CANARY}`));
		await settle(c.id);
		const row = chatRow(c.id);
		expect(row.private).toBe(1);
		expect(row.private_reason).toMatch(/^Marked private automatically/);
		expect(row.title).not.toContain(CANARY);
		// The title role is untrusted, so the title came from the chat's trusted model.
		expect(trustedSaw().filter((r) => r.body.includes('conversation title'))).not.toEqual([]);
		expectNoLeak();
		const reply = getDb()
			.prepare("SELECT parts FROM messages WHERE conversation_id = ? AND role = 'assistant'")
			.get(c.id) as { parts: string };
		expect(JSON.parse(reply.parts)).toContainEqual(
			expect.objectContaining({ type: PRIVACY_NOTICE_PART })
		);
	});

	it('a reply that restates private data makes the chat private before its title call', async () => {
		replies.text = `Your IBAN is ${CANARY}`;
		const c = publicChat(fx.trusted);
		await drain(await send(c.id, 'What is my IBAN again?'));
		await settle(c.id);
		await vi.waitFor(() => expect(chatRow(c.id).private).toBe(1));
		expectNoLeak();
		const reply = messagesOf(c.id).find((m) => m.role === 'assistant')!;
		// At the end of the reply, saying the reply was what looked private.
		expect(reply.parts.at(-1)).toMatchObject({
			type: PRIVACY_NOTICE_PART,
			data: { source: 'reply' }
		});
	});

	it('a harmless chat stays public and its title goes to the title role', async () => {
		const c = publicChat(fx.trusted);
		await drain(await send(c.id, 'What is the capital of France?'));
		await settle(c.id);
		expect(chatRow(c.id).private).toBe(0);
		expect(canary.untrustedSaw().some((r) => r.body.includes('conversation title'))).toBe(true);
	});

	it('a trusted chat streams its reply without waiting for the message check', async () => {
		const release = holdDecisions();
		const c = publicChat(fx.trusted);
		const turn = send(c.id, `Call me on ${CANARY}`);
		const res = await raceTurn(turn);
		expect(res).not.toBe('waiting');
		// The check is still running: the chat isn't private yet.
		expect(chatRow(c.id).private).toBe(0);
		release();
		await drain(res as Response);
		await settle(c.id);
		await vi.waitFor(() => expect(chatRow(c.id).private).toBe(1));
		expect(chatRow(c.id).title).not.toContain(CANARY);
		expectNoLeak();
		expect(messagesOf(c.id).find((m) => m.role === 'assistant')!.parts).toContainEqual(
			expect.objectContaining({ type: PRIVACY_NOTICE_PART })
		);
	});

	it('a chat on an untrusted model still waits for the message check', async () => {
		const release = holdDecisions();
		const c = publicChat(fx.untrusted);
		const turn = send(c.id, `Call me on ${CANARY}`).catch((e: unknown) => e);
		expect(await raceTurn(turn as Promise<Response>, 300)).toBe('waiting');
		release();
		expect(await turn).toBeInstanceOf(ChatRequestError);
		expectNoLeak();
	});
});
