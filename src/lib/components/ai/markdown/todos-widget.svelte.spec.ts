import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import TodosWidget from './todos-widget.svelte';

const now = Date.parse('2026-11-09T10:00:00Z');
const viewerTimeZone = 'Europe/Berlin';

function renderTodos(payload: unknown) {
	return render(TodosWidget, {
		code: typeof payload === 'string' ? payload : JSON.stringify(payload),
		isIncomplete: false,
		now,
		viewerTimeZone
	});
}

describe('TodosWidget', () => {
	it('shows a loading state while the fence is incomplete', async () => {
		const screen = render(TodosWidget, { code: '{"items":[', isIncomplete: true });
		await expect.element(screen.getByText('Loading reminders…').first()).toBeInTheDocument();
	});

	it('shows the error state for unusable payloads', async () => {
		const screen = renderTodos('{"items":"nope"}');
		await expect.element(screen.getByText('Could not render reminders')).toBeInTheDocument();
	});

	it('renders a single list with due dates, overdue items and completed ones', async () => {
		const screen = renderTodos({
			items: [
				{ title: 'Call landlord', due: '2026-11-06', priority: 'high', list: 'Personal' },
				{ title: 'Book flights', due: '2026-11-10', flagged: true, list: 'Personal' },
				{ title: 'Pay bill', done: true, list: 'Personal' }
			]
		});
		await expect.element(screen.getByRole('heading', { name: 'Personal' })).toBeInTheDocument();
		await expect.element(screen.getByText('2 open · 1 completed')).toBeInTheDocument();
		await expect.element(screen.getByText('1 overdue')).toBeInTheDocument();
		await expect.element(screen.getByText(/^Overdue · /)).toBeInTheDocument();
		await expect.element(screen.getByText('Tomorrow')).toBeInTheDocument();
		await expect.element(screen.getByText('1 completed', { exact: true })).toBeInTheDocument();
		await expect.element(screen.getByLabelText('Flagged')).toBeInTheDocument();
	});

	it('shows a header per list when there are several', async () => {
		const screen = renderTodos([
			{ title: 'Milk', list: 'Groceries' },
			{ title: 'Taxes', list: 'Admin' }
		]);
		await expect.element(screen.getByRole('heading', { name: 'Reminders' })).toBeInTheDocument();
		await expect.element(screen.getByRole('heading', { name: /Groceries/ })).toBeInTheDocument();
		await expect.element(screen.getByRole('heading', { name: /Admin/ })).toBeInTheDocument();
	});

	it('says so when there is nothing to do', async () => {
		const screen = renderTodos({ items: [] });
		await expect.element(screen.getByText('Nothing to do.')).toBeInTheDocument();
	});
});
