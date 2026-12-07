import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import EmailWidget from './email-widget.svelte';

const now = Date.parse('2026-12-07T10:00:00Z');
const viewerTimeZone = 'Europe/Berlin';

function renderEmail(payload: unknown) {
	return render(EmailWidget, {
		code: typeof payload === 'string' ? payload : JSON.stringify(payload),
		isIncomplete: false,
		now,
		viewerTimeZone
	});
}

describe('EmailWidget', () => {
	it('shows a loading state while the fence is incomplete', async () => {
		const screen = render(EmailWidget, { code: '{"emails":[', isIncomplete: true });
		await expect.element(screen.getByText('Loading email…').first()).toBeInTheDocument();
	});

	it('shows the error state for unusable payloads', async () => {
		const screen = renderEmail({ emails: [{ nope: 1 }] });
		await expect.element(screen.getByText('Could not render this email')).toBeInTheDocument();
	});

	it('shows a draft whole, marks its gaps and opens it in a mail app', async () => {
		const screen = renderEmail({
			emails: [
				{
					draft: true,
					to: ['Marta Costa <marta@example.com>'],
					cc: 'lea@example.com',
					subject: 'Heating in 3B',
					body: 'Hi Marta,\n\nI am home on [days].'
				}
			]
		});
		await expect.element(screen.getByRole('heading', { name: 'Email draft' })).toBeInTheDocument();
		await expect
			.element(screen.getByRole('heading', { name: 'Heating in 3B' }))
			.toBeInTheDocument();
		await expect.element(screen.getByText('[days]')).toBeInTheDocument();
		const link = screen.getByRole('link', { name: 'Open in mail app' });
		await expect
			.element(link)
			.toHaveAttribute(
				'href',
				'mailto:marta%40example.com?cc=lea%40example.com&subject=Heating%20in%203B&body=Hi%20Marta%2C%0D%0A%0D%0AI%20am%20home%20on%20%5Bdays%5D.'
			);
		await expect.element(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
	});

	it('lists several messages as an inbox with unread counts', async () => {
		const screen = renderEmail({
			title: 'Inbox',
			emails: [
				{
					from: 'TAP <noreply@flytap.com>',
					subject: 'Booking confirmed',
					date: '2026-12-07T08:12',
					unread: true
				},
				{
					from: { name: 'Jonas', email: 'jonas@example.com' },
					subject: 'Review moved',
					date: 'Fri, 04 Dec 2026 16:05:00 +0100'
				}
			]
		});
		await expect.element(screen.getByRole('heading', { name: 'Inbox' })).toBeInTheDocument();
		await expect.element(screen.getByText('1 unread')).toBeInTheDocument();
		await expect.element(screen.getByText('2 messages')).toBeInTheDocument();
		await expect.element(screen.getByText('Jonas')).toBeInTheDocument();
		// Received mail offers a reply to its sender, never a send.
		const replies = [...screen.container.querySelectorAll('a[href^="mailto:"]')];
		expect(replies.map((a) => a.textContent?.trim())).toEqual(['Reply', 'Reply']);
		expect(replies[0].getAttribute('href')).toBe(
			'mailto:noreply%40flytap.com?subject=Re%3A%20Booking%20confirmed'
		);
	});
});
