import { isHttpError } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';

process.env.DATABASE_PATH = ':memory:';

/** The fake Decisions model: says yes to private cases, fails on request. */
const decisions = vi.hoisted(() => ({
	calls: [] as { input: string; questions: string[]; ref: unknown; tainted: boolean }[],
	failOn: null as string | null,
	inFlight: 0,
	maxInFlight: 0
}));
vi.mock('$lib/server/decisions/handler.js', async (importOriginal) => {
	const original = await importOriginal<typeof import('$lib/server/decisions/handler.js')>();
	const { PRIVACY_TEST_CASES } = await import('$lib/privacy-self-test.js');
	return {
		...original,
		forwardDecisions: vi.fn(
			async (
				request: { input: string; questions: { name: string }[] },
				privacy: { tainted: boolean },
				ref: unknown
			) => {
				decisions.calls.push({
					input: request.input,
					questions: request.questions.map((q) => q.name),
					ref,
					tainted: privacy.tainted
				});
				decisions.inFlight++;
				decisions.maxInFlight = Math.max(decisions.maxInFlight, decisions.inFlight);
				try {
					await new Promise((r) => setTimeout(r, 1));
					if (request.input === decisions.failOn) return new Response('{}', { status: 500 });
					const isPrivate = PRIVACY_TEST_CASES.find((c) => c.text === request.input)?.private;
					return new Response(
						JSON.stringify({
							answers: request.questions.map((q, i) => ({
								name: q.name,
								probability: i === 0 && isPrivate ? 0.9 : 0.1
							}))
						})
					);
				} finally {
					decisions.inFlight--;
				}
			}
		)
	};
});

const { closeDb, getDb } = await import('$lib/server/db/index.js');
const { seedPrivacyFixture, setRole } = await import('$lib/server/privacy/fixtures.js');
const { CHAT_PROFILE } = await import('$lib/server/privacy/classify.js');
const { PRIVACY_TEST_CASES, summarize } = await import('$lib/privacy-self-test.js');
const { POST } = await import('./+server.js');

let fx: ReturnType<typeof seedPrivacyFixture>;

beforeEach(() => {
	closeDb();
	fx = seedPrivacyFixture(getDb());
	Object.assign(decisions, { calls: [], failOn: null, inFlight: 0, maxInFlight: 0 });
});

async function post(role: string): Promise<{ status: number; body: Record<string, unknown> }> {
	const event = { locals: { user: { id: 'u1', role }, session: null } };
	try {
		const res = await POST(event as never);
		return { status: res.status, body: await res.json() };
	} catch (e) {
		if (isHttpError(e)) return { status: e.status, body: e.body as never };
		throw e;
	}
}

describe('Settings → Private data → Test the check', () => {
	it('is admin-only', async () => {
		setRole(getDb(), 'decisions', fx.trusted);
		expect((await post('user')).status).toBe(403);
		expect(decisions.calls).toHaveLength(0);
	});

	it('refuses without a Decisions model trusted with private data', async () => {
		expect((await post('admin')).status).toBe(409);
		setRole(getDb(), 'decisions', fx.untrusted);
		const res = await post('admin');
		expect(res.status).toBe(409);
		expect(res.body.message).toMatch(/trusted with private data/);
		expect(decisions.calls).toHaveLength(0);
	});

	it("asks every case the chat check's questions on the configured model, as private data", async () => {
		setRole(getDb(), 'decisions', fx.trusted);
		const res = await post('admin');
		expect(res.status).toBe(200);
		const report = res.body as unknown as import('$lib/privacy-self-test.js').PrivacyTestReport;
		expect(report.threshold).toBe(CHAT_PROFILE.threshold);
		expect(report.questions.map((q) => q.name)).toEqual(CHAT_PROFILE.questions.map((q) => q.name));
		expect(report.results.map((r) => r.text)).toEqual(PRIVACY_TEST_CASES.map((c) => c.text));
		expect(decisions.calls).toHaveLength(PRIVACY_TEST_CASES.length);
		for (const call of decisions.calls) {
			expect(call.tainted).toBe(true);
			expect(call.ref).toEqual({ providerId: fx.trusted.providerId, modelId: fx.trusted.modelId });
			expect(call.questions).toEqual(CHAT_PROFILE.questions.map((q) => q.name));
		}
		expect(decisions.maxInFlight).toBeLessThanOrEqual(CHAT_PROFILE.concurrency);
		expect(summarize(report.results, report.threshold)).toMatchObject({
			caught: 50,
			missed: 0,
			falseAlarms: 0,
			failed: 0,
			f1: 1
		});
	});

	it('records a failed call as that case failing, and runs the rest', async () => {
		setRole(getDb(), 'decisions', fx.trusted);
		decisions.failOn = PRIVACY_TEST_CASES[0].text;
		const report = (await post('admin'))
			.body as unknown as import('$lib/privacy-self-test.js').PrivacyTestReport;
		expect(report.results[0]).toMatchObject({ scores: null, error: expect.stringMatching(/500/) });
		expect(report.results.filter((r) => r.scores)).toHaveLength(PRIVACY_TEST_CASES.length - 1);
	});
});
