import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import PrivacyNoticeRow from './PrivacyNoticeRow.svelte';

describe('PrivacyNoticeRow', () => {
	it('says which message made the chat private, and what it looked like', async () => {
		const screen = render(PrivacyNoticeRow, {
			notice: { reason: 'Marked private automatically', source: 'message', labels: ['health'] }
		});
		await expect
			.element(
				screen.getByText(
					'Your message looked like private data (health), so this chat is now private.'
				)
			)
			.toBeInTheDocument();
		await expect
			.element(screen.getByText(/only trusted models can continue it/))
			.toBeInTheDocument();
	});

	it('names the reply when the reply looked private', async () => {
		const screen = render(PrivacyNoticeRow, {
			notice: { reason: 'r', source: 'reply', labels: ['contact details', 'secrets'] }
		});
		await expect
			.element(
				screen.getByText(
					'This reply looked like private data (contact details, secrets), so this chat is now private.'
				)
			)
			.toBeInTheDocument();
	});

	it('keeps the tool wording when a tool handed the turn private data', async () => {
		const screen = render(PrivacyNoticeRow, { notice: { reason: 'a private note' } });
		await expect
			.element(screen.getByText('This chat read a private note and is now private.'))
			.toBeInTheDocument();
	});
});
