import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import type { PrivacyCheck } from '$lib/private-data.js';
import PrivacyCheckRow from './PrivacyCheckRow.svelte';

describe('PrivacyCheckRow', () => {
	it('says a message went out unchecked and links to the settings', async () => {
		const screen = render(PrivacyCheckRow, { check: { kind: 'message', state: 'failed' } });
		await expect
			.element(screen.getByText(/Couldn't check your message for private data/))
			.toBeInTheDocument();
		await expect
			.element(screen.getByRole('link', { name: 'Review settings' }))
			.toHaveAttribute('href', '/settings/private-data');
	});

	it('adds no line for a running or clean check, or one the notice explains', async () => {
		for (const check of [
			{ kind: 'message', state: 'checking' },
			{ kind: 'reply', state: 'clear' },
			{ kind: 'message', state: 'private', labels: ['health'], promoted: true }
		] satisfies PrivacyCheck[]) {
			const screen = render(PrivacyCheckRow, { check });
			await expect.element(screen.getByRole('note')).not.toBeInTheDocument();
		}
	});
});
