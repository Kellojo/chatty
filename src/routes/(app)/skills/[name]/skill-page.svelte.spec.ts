import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import '../../../layout.css';

vi.mock('$app/state', () => ({
	page: { params: {}, url: new URL('http://localhost/skills/notes'), data: {} },
	navigating: { to: null },
	updated: { current: false }
}));
vi.mock('$app/navigation', () => ({
	goto: vi.fn(),
	invalidate: vi.fn(),
	invalidateAll: vi.fn(),
	afterNavigate: vi.fn(),
	beforeNavigate: vi.fn(),
	onNavigate: vi.fn()
}));

const { default: SkillPage } = await import('./+page.svelte');

/** Page data as a load returns it: new objects every time. */
function pageData(name: string, title: string) {
	return {
		skill: {
			name,
			scope: 'user',
			title,
			description: 'Takes notes',
			enabled: true,
			source: 'user',
			version: null,
			author: null,
			references: [],
			frontmatter: { when: null, tools: [] },
			body: 'Write it down.'
		},
		scope: 'user',
		canEdit: true,
		invocations: [],
		timeFormat: '24h',
		tools: [],
		isAdmin: false
	} as never;
}

const titleField = () => page.getByRole('textbox', { name: 'Title' });

describe('Skill page', () => {
	it('keeps unsaved edits when a background refresh brings new data', async () => {
		const view = await render(SkillPage, { data: pageData('notes', 'Notes') });
		await titleField().fill('My unsaved title');
		await view.rerender({ data: pageData('notes', 'Notes') });
		await expect.element(titleField()).toHaveValue('My unsaved title');
	});

	it('follows refreshed data while nothing is edited', async () => {
		const view = await render(SkillPage, { data: pageData('notes', 'Notes') });
		await view.rerender({ data: pageData('notes', 'Changed elsewhere') });
		await expect.element(titleField()).toHaveValue('Changed elsewhere');
	});

	it('starts over when another skill opens', async () => {
		const view = await render(SkillPage, { data: pageData('notes', 'Notes') });
		await titleField().fill('My unsaved title');
		await view.rerender({ data: pageData('notes-copy', 'Notes copy') });
		await expect.element(titleField()).toHaveValue('Notes copy');
	});
});
