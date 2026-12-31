import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import '../../../../../routes/layout.css';

vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn() }));

const { default: PaperlessDialog } = await import('./PaperlessDialog.svelte');

const off = { enabled: false, available: false };
const on = { enabled: true, available: true };
const account = { baseUrl: 'https://paperless.test', private: false };

function stubFetch(status = 200, body: unknown = {}) {
	const mock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
		async () => new Response(JSON.stringify(body), { status })
	);
	vi.stubGlobal('fetch', mock);
	return mock;
}
afterEach(() => vi.unstubAllGlobals());

async function fillForm() {
	await page.getByLabelText('Address').fill('https://paperless.test');
	await page.getByLabelText('API token').fill('made-up');
	await page.getByRole('button', { name: 'Connect' }).click();
}

describe('PaperlessDialog', () => {
	it('sends the address and token', async () => {
		const mock = stubFetch();
		render(PaperlessDialog, { open: true, account: null, privateData: off });
		await fillForm();
		await expect.poll(() => mock.mock.calls.length).toBe(1);
		const [url, init] = mock.mock.calls[0];
		expect([url, init.method]).toEqual(['/api/paperless', 'PUT']);
		expect(JSON.parse(String(init.body))).toEqual({
			url: 'https://paperless.test',
			token: 'made-up',
			private: false
		});
	});

	it('shows why connecting failed and keeps the form', async () => {
		stubFetch(400, { message: 'Paperless didn’t accept the token' });
		render(PaperlessDialog, { open: true, account: null, privateData: off });
		await fillForm();
		await expect.element(page.getByRole('alert')).toHaveTextContent('didn’t accept the token');
		await expect.element(page.getByLabelText('Address')).toHaveValue('https://paperless.test');
	});

	it('starts private where private data is available, and hides the switch otherwise', async () => {
		const screen = await render(PaperlessDialog, { open: true, account: null, privateData: on });
		await expect.element(page.getByRole('switch')).toBeChecked();
		await screen.rerender({ privateData: off });
		await expect.element(page.getByRole('switch')).not.toBeInTheDocument();
	});

	it('saves the private switch of a connected account at once', async () => {
		const mock = stubFetch();
		render(PaperlessDialog, { open: true, account, privateData: on });
		await expect.element(page.getByText(account.baseUrl)).toBeInTheDocument();
		await page.getByRole('switch').click();
		await expect.poll(() => mock.mock.calls.length).toBe(1);
		const [, init] = mock.mock.calls[0];
		expect([init.method, init.body]).toEqual(['PATCH', '{"private":true}']);
	});
});
