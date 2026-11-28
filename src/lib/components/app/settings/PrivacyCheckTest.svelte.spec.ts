import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import '../../../../routes/layout.css';
import { PRIVACY_TEST_CASES, type PrivacyTestReport } from '$lib/privacy-self-test.js';

const { default: PrivacyCheckTest } = await import('./PrivacyCheckTest.svelte');

/** A model that catches every private case but the first and flags the first harmless one. */
function report(): PrivacyTestReport {
	const firstHarmless = PRIVACY_TEST_CASES.findIndex((c) => !c.private);
	return {
		model: 'laya (LM Studio)',
		threshold: 0.6,
		questions: [
			{ name: 'health', label: 'health' },
			{ name: 'money', label: 'money' }
		],
		durationMs: 1234,
		results: PRIVACY_TEST_CASES.map((c, i) => {
			const flagged = c.private ? i !== 0 : i === firstHarmless;
			return { ...c, scores: { health: flagged ? 0.9 : 0.2, money: 0.1 } };
		})
	};
}

afterEach(() => vi.unstubAllGlobals());

describe('Test the check', () => {
	it('runs the test and shows what was caught, missed and wrongly flagged', async () => {
		const fetchMock = vi.fn(async () => new Response(JSON.stringify(report()), { status: 200 }));
		vi.stubGlobal('fetch', fetchMock);
		render(PrivacyCheckTest, { model: 'laya (LM Studio)' });
		await page.getByRole('button', { name: 'Run test' }).click();

		await expect.element(page.getByTestId('privacy-test-summary')).toHaveTextContent('49/50');
		expect(fetchMock).toHaveBeenCalledWith('/api/settings/private-data/test', { method: 'POST' });
		const summary = page.getByTestId('privacy-test-summary');
		await expect.element(summary).toHaveTextContent('1/50');
		await expect.element(page.getByRole('button', { name: 'Wrong (2)' })).toBeVisible();
		await expect.element(page.getByText(PRIVACY_TEST_CASES[0].text)).toBeVisible();
	});

	it('shows why the test could not run', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(
				async () =>
					new Response(JSON.stringify({ message: 'Needs a Decisions model' }), { status: 409 })
			)
		);
		render(PrivacyCheckTest, { model: null });
		await page.getByRole('button', { name: 'Run test' }).click();
		await expect.element(page.getByRole('alert')).toHaveTextContent('Needs a Decisions model');
	});
});
