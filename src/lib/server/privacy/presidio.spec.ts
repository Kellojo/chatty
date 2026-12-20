import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.DATABASE_PATH = ':memory:';
process.env.MEMORY_VOLUME = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-chat-presidio-'));

/** What the fake Decisions model says yes to; `failing` makes every call fail. */
const decisions = vi.hoisted(() => ({ yes: [] as string[], failing: false }));
vi.mock('../decisions/handler.js', async (importOriginal) => {
	const original = await importOriginal<typeof import('../decisions/handler.js')>();
	return {
		...original,
		forwardDecisions: vi.fn(async (request: { questions: { name: string }[] }) => {
			if (decisions.failing) throw new Error('model down');
			return new Response(
				JSON.stringify({
					answers: request.questions.map((q) => ({
						type: 'predicate',
						name: q.name,
						probability: decisions.yes.includes(q.name) ? 0.9 : 0.1
					}))
				})
			);
		})
	};
});

const { closeDb, getDb } = await import('../db/index.js');
const { setSetting } = await import('../db/repo/settings.js');
const { classifySensitive, CHAT_PROFILE } = await import('./classify.js');
const { seedPrivacyFixture, setRole } = await import('./fixtures.js');
const presidio = await import('./presidio.js');
const { createConversation } = await import('../db/repo/conversations.js');
const { createMessage } = await import('../db/repo/messages.js');
const { setPrivateDataEnabled } = await import('./feature.js');
const { BREAKER_FAILURES, BREAKER_WINDOW_MS, chatCheckStatus, checkChatText, resetChatChecks } =
	await import('./chat-check.js');
const { sweepMemoryPrivacy } = await import('./sweep.js');
const { readConcept, writeConcept } = await import('../memory/bundle.js');

const BASE = 'http://presidio:3000';

/** A fake analyzer: finds the listed values in the text, for the languages it has. */
const fake = {
	languages: ['en'] as string[],
	hits: [] as { entity: string; value: string; score?: number }[],
	down: false,
	analyzed: [] as { text: string; language: string; entities: string[] }[]
};

const fakeFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
	if (fake.down) throw new TypeError('fetch failed');
	const url = new URL(String(input));
	const language = url.searchParams.get('language');
	if (url.pathname === '/supportedentities') {
		if (!language || !fake.languages.includes(language)) {
			return Response.json({ error: `No matching recognizers for ${language}` }, { status: 500 });
		}
		return Response.json(['PERSON', 'EMAIL_ADDRESS', 'PHONE_NUMBER', 'IBAN_CODE', 'CREDIT_CARD']);
	}
	if (url.pathname === '/analyze') {
		const body = JSON.parse(String(init?.body)) as {
			text: string;
			language: string;
			entities: string[];
		};
		if (!fake.languages.includes(body.language)) {
			return Response.json({ error: 'No NLP engine for language' }, { status: 500 });
		}
		fake.analyzed.push(body);
		return Response.json(
			fake.hits
				.filter((h) => body.entities.includes(h.entity) && body.text.includes(h.value))
				.map((h) => {
					const start = body.text.indexOf(h.value);
					return { entity_type: h.entity, start, end: start + h.value.length, score: h.score ?? 1 };
				})
		);
	}
	return new Response('not found', { status: 404 });
}) as unknown as typeof fetch;

let fx: ReturnType<typeof seedPrivacyFixture>;
beforeEach(() => {
	closeDb();
	fx = seedPrivacyFixture(getDb());
	setRole(getDb(), 'decisions', fx.trusted);
	presidio.resetPresidioCache();
	resetChatChecks();
	vi.mocked(fakeFetch).mockClear();
	decisions.yes = [];
	decisions.failing = false;
	fake.languages = ['en'];
	fake.hits = [];
	fake.down = false;
	fake.analyzed = [];
	vi.stubGlobal('fetch', fakeFetch);
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('Presidio setup', () => {
	it('saves a working URL, cleaned up, with the languages it analyzes', async () => {
		const db = getDb();
		fake.languages = ['en', 'de'];
		await presidio.savePresidioUrl(db, ' http://presidio:3000/analyze/ ');
		expect(presidio.getPresidioInfo(db)).toEqual({
			source: 'app',
			url: BASE,
			languages: ['en', 'de']
		});
	});

	it('refuses a URL that does not answer and saves nothing', async () => {
		const db = getDb();
		fake.down = true;
		await expect(presidio.savePresidioUrl(db, BASE)).rejects.toThrow(/unreachable/);
		expect(presidio.getPresidioInfo(db).source).toBeNull();
	});

	it('refuses something that is not a URL', async () => {
		await expect(presidio.savePresidioUrl(getDb(), 'presidio')).rejects.toThrow(/full URL/);
	});

	it('shows a saved instance that stopped answering as unreachable', async () => {
		const db = getDb();
		setSetting(db, 'privacy.presidio.url', BASE);
		fake.down = true;
		expect((await presidio.loadPresidioInfo(db)).languages).toBeNull();
	});
});

describe('detectWithPresidio', () => {
	it('is null when Presidio is not set up', async () => {
		expect(await presidio.detectWithPresidio(getDb(), 'Mail me at jana@gmail.com')).toBeNull();
		expect(fakeFetch).not.toHaveBeenCalledWith(
			expect.stringContaining('/analyze'),
			expect.anything()
		);
	});

	it('maps hits to labels and only asks for the entities it needs', async () => {
		const db = getDb();
		setSetting(db, 'privacy.presidio.url', BASE);
		fake.hits = [
			{ entity: 'EMAIL_ADDRESS', value: 'jana@gmail.com' },
			{ entity: 'IBAN_CODE', value: 'DE89 3704 0044 0532 0130 00' },
			{ entity: 'PERSON', value: 'Jana' }
		];
		const labels = await presidio.detectWithPresidio(
			db,
			'Jana here: jana@gmail.com, IBAN DE89 3704 0044 0532 0130 00'
		);
		expect(labels?.sort()).toEqual(['contact details', 'money']);
		expect(fake.analyzed[0].entities).not.toContain('PERSON');
	});

	it('leaves out example data and weak hits', async () => {
		const db = getDb();
		setSetting(db, 'privacy.presidio.url', BASE);
		fake.hits = [
			{ entity: 'EMAIL_ADDRESS', value: 'test@example.com' },
			{ entity: 'PHONE_NUMBER', value: '555-0100' },
			{ entity: 'CREDIT_CARD', value: '4111 1111 1111 1111' },
			{ entity: 'PHONE_NUMBER', value: '12.345.678', score: 0.2 }
		];
		const text =
			'const user = { email: "test@example.com", phone: "555-0100" }; card 4111 1111 1111 1111, v12.345.678';
		expect(await presidio.detectWithPresidio(db, text)).toEqual([]);
	});

	it('asks every language the instance analyzes', async () => {
		const db = getDb();
		setSetting(db, 'privacy.presidio.url', BASE);
		fake.languages = ['en', 'de'];
		await presidio.detectWithPresidio(db, 'Meine Handynummer ist 0151 23456789');
		expect(fake.analyzed.map((a) => a.language).sort()).toEqual(['de', 'de', 'en', 'en']);
	});

	it('is null when the instance fails, and does not ask again right away', async () => {
		const db = getDb();
		setSetting(db, 'privacy.presidio.url', BASE);
		fake.down = true;
		expect(await presidio.detectWithPresidio(db, 'Call me on 0171 2345678')).toBeNull();
		const calls = vi.mocked(fakeFetch).mock.calls.length;
		expect(await presidio.detectWithPresidio(db, 'Call me on 0171 2345678')).toBeNull();
		expect(vi.mocked(fakeFetch).mock.calls.length).toBe(calls);
	});
});

describe('classifySensitive with Presidio', () => {
	it('adds Presidio hits to the model labels', async () => {
		const db = getDb();
		setSetting(db, 'privacy.presidio.url', BASE);
		decisions.yes = ['health'];
		fake.hits = [{ entity: 'PHONE_NUMBER', value: '0171 2345678' }];
		const labels = await classifySensitive(
			db,
			'I have diabetes, call me on 0171 2345678',
			CHAT_PROFILE
		);
		expect(labels).toEqual(['health', 'contact details']);
	});

	it('keeps Presidio hits when the model fails', async () => {
		const db = getDb();
		setSetting(db, 'privacy.presidio.url', BASE);
		decisions.failing = true;
		fake.hits = [{ entity: 'EMAIL_ADDRESS', value: 'jana@gmail.com' }];
		expect(await classifySensitive(db, 'Mail me at jana@gmail.com', CHAT_PROFILE)).toEqual([
			'contact details'
		]);
	});

	it('is still a failed check when the model fails and Presidio finds nothing', async () => {
		const db = getDb();
		setSetting(db, 'privacy.presidio.url', BASE);
		decisions.failing = true;
		expect(await classifySensitive(db, 'Plan a trip to Lisbon', CHAT_PROFILE)).toBeNull();
	});

	it('keeps the model answer when Presidio is down', async () => {
		const db = getDb();
		setSetting(db, 'privacy.presidio.url', BASE);
		fake.down = true;
		decisions.yes = ['money'];
		expect(await classifySensitive(db, 'I owe my brother 3,500 EUR', CHAT_PROFILE)).toEqual([
			'money'
		]);
	});
});

describe('degraded checks: Presidio alone', () => {
	const MAIL = 'Mail me at jana@gmail.com';

	function publicChat(text: string) {
		const db = getDb();
		setPrivateDataEnabled(db, true);
		const c = createConversation(db, fx.userId, { title: '', ...fx.untrusted, private: false });
		const m = createMessage(db, {
			conversationId: c.id,
			role: 'user',
			parts: [{ type: 'text', text }]
		});
		return { id: c.id, messageId: m.id };
	}

	const check = (chat: { id: string; messageId: string }, text: string) =>
		checkChatText(getDb(), fx.userId, chat.id, {
			messageId: chat.messageId,
			text,
			kind: 'message'
		});

	const isPrivate = (id: string) =>
		(
			getDb().prepare('SELECT private FROM conversations WHERE id = ?').get(id) as {
				private: number;
			}
		).private === 1;

	it('checks a chat without a trusted Decisions model', async () => {
		const db = getDb();
		setRole(db, 'decisions', fx.untrusted);
		setSetting(db, 'privacy.presidio.url', BASE);
		fake.hits = [{ entity: 'EMAIL_ADDRESS', value: 'jana@gmail.com' }];
		const chat = publicChat(MAIL);
		expect(await check(chat, MAIL)).toMatchObject({
			labels: ['contact details'],
			promoted: true
		});
		expect(isPrivate(chat.id)).toBe(true);
	});

	it('leaves a chat alone when Presidio finds nothing, and records nothing', async () => {
		const db = getDb();
		setRole(db, 'decisions', fx.untrusted);
		setSetting(db, 'privacy.presidio.url', BASE);
		const chat = publicChat('Plan a trip to Lisbon');
		expect((await check(chat, 'Plan a trip to Lisbon')).labels).toBeNull();
		expect(isPrivate(chat.id)).toBe(false);
		expect(db.prepare('SELECT COUNT(*) AS n FROM message_privacy_checks').get()).toEqual({ n: 0 });
	});

	it('skips the chat check without a model or Presidio', async () => {
		setRole(getDb(), 'decisions', fx.untrusted);
		const chat = publicChat(MAIL);
		expect((await check(chat, MAIL)).labels).toBeNull();
		expect(fakeFetch).not.toHaveBeenCalled();
	});

	it('checks a chat while model checks are paused', async () => {
		const db = getDb();
		decisions.failing = true;
		let now = Date.now();
		vi.spyOn(Date, 'now').mockImplementation(() => now);
		for (let i = 0; i < BREAKER_FAILURES; i++) {
			now += BREAKER_WINDOW_MS + 1;
			await check(publicChat('Plan a trip'), 'Plan a trip');
		}
		expect(chatCheckStatus().pausedUntil).not.toBeNull();

		setSetting(db, 'privacy.presidio.url', BASE);
		fake.hits = [{ entity: 'EMAIL_ADDRESS', value: 'jana@gmail.com' }];
		const chat = publicChat(MAIL);
		expect(await check(chat, MAIL)).toMatchObject({ promoted: true });
		expect(isPrivate(chat.id)).toBe(true);
		expect(chatCheckStatus().pausedUntil).not.toBeNull();
	});

	it('sweeps memory without a trusted Decisions model, marking only hits', async () => {
		const db = getDb();
		setRole(db, 'decisions', fx.untrusted);
		setSetting(db, 'privacy.presidio.url', BASE);
		fake.hits = [{ entity: 'EMAIL_ADDRESS', value: 'jana@gmail.com' }];
		const save = (p: string, body: string) =>
			writeConcept(
				db,
				'user',
				fx.userId,
				p,
				{ frontmatter: { title: p }, body },
				{ author: 't', userId: fx.userId }
			);
		for (const p of ['a', 'b', 'c', 'd']) await save(p, 'Likes hiking');
		await save('mail', MAIL);

		const res = await sweepMemoryPrivacy(db, 'user', fx.userId);
		expect(res.marked).toEqual(['mail.md']);
		expect((await readConcept('user', fx.userId, 'mail'))?.frontmatter.private).toBe(true);
		expect((await readConcept('user', fx.userId, 'a'))?.frontmatter.private).toBeUndefined();
		expect(db.prepare('SELECT COUNT(*) AS n FROM memory_privacy_checks').get()).toEqual({ n: 0 });
	});
});
