import { describe, expect, it, vi } from 'vitest';

process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';

vi.mock('$lib/server/chat/service.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('$lib/server/chat/service.js')>();
	return {
		...actual,
		handleChatRequest: vi.fn(async () => {
			throw new actual.ChatRequestError(409, 'This message looks private.', {
				code: 'private_data_detected',
				labels: ['health']
			});
		})
	};
});

const { POST } = await import('./+server.js');

describe('POST /api/chat errors', () => {
	it("passes a refusal's code on, so the client can offer the right action", async () => {
		const res = await POST({
			locals: { user: { id: 'u1', role: 'user' }, session: null },
			request: new Request('http://localhost/api/chat', {
				method: 'POST',
				body: JSON.stringify({
					conversationId: 'c1',
					message: { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'hi' }] }
				})
			})
		} as never);
		expect(res.status).toBe(409);
		expect(await res.json()).toEqual({
			code: 'private_data_detected',
			labels: ['health'],
			message: 'This message looks private.'
		});
	});
});
