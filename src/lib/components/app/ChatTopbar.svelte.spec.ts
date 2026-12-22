import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import '../../../routes/layout.css';
import type { CodingConversation } from '$lib/coding-environments.js';
import type { Conversation, PickerModelGroup } from '$lib/types.js';

vi.mock('$app/state', () => ({
	page: {
		params: { id: 'c1' },
		url: new URL('http://localhost/chat/c1'),
		data: { user: { role: 'admin' }, unreadIds: [] }
	},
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

const { default: ChatTopbar } = await import('./ChatTopbar.svelte');

const conv = (patch: Partial<Conversation> = {}): Conversation => ({
	id: 'c1',
	kind: 'chat',
	origin: 'user',
	agentRun: null,
	title: 'Weekend trip to Lisbon',
	providerId: 'p',
	modelId: 'm1',
	systemPrompt: null,
	memoryEnabled: false,
	maxSteps: null,
	temperature: null,
	maxTokens: null,
	pinned: false,
	private: false,
	privateReason: null,
	agentId: null,
	settledAt: null,
	settledReason: null,
	snoozedUntil: null,
	wokeAt: null,
	coding: null,
	hasBoard: false,
	createdAt: 0,
	updatedAt: 0,
	...patch
});

const task = (patch: Partial<CodingConversation> = {}): CodingConversation => ({
	conversationId: 'c1',
	environmentId: 'e1',
	projectId: 'p1',
	projectTitle: 'submarine-game',
	threadId: 't1',
	providerInstanceId: 'claude',
	model: 'claude-opus-5-5',
	effort: { id: 'effort', value: 'high' },
	runtimeMode: 'full-access',
	workspaceMode: 'worktree',
	baseBranch: 'main',
	branch: 'claude/water-shader',
	prUrl: null,
	prState: null,
	status: 'idle',
	pendingRequest: null,
	lastError: null,
	autoStart: false,
	runStartedAt: null,
	diff: { insertions: 248, deletions: 61 },
	context: null,
	...patch
});

const model = (modelId: string, displayName: string) => ({
	providerId: 'p',
	modelId,
	displayName,
	capabilities: []
});
const groups = [
	{
		provider: { id: 'p', name: 'Provider', trusted: false },
		models: [model('m1', 'Model One'), model('m2', 'Model Two')]
	}
] as unknown as PickerModelGroup[];

const props = (patch: Record<string, unknown> = {}) => ({
	conversation: conv(),
	groups,
	onupdated: () => {},
	...patch
});

const titleButton = () =>
	page.getByRole('button', { name: /details and actions|conversation actions/ });
const menuItem = (name: string) => page.getByRole('menuitem', { name });

beforeEach(() => {
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => new Response('{}', { status: 404 }))
	);
});
afterEach(() => {
	vi.unstubAllGlobals();
});

describe('ChatTopbar on a phone', () => {
	beforeEach(() => page.viewport(390, 800));

	it('opens the model list from the title menu', async () => {
		render(ChatTopbar, props());
		await expect.element(titleButton()).toHaveTextContent('Model One');
		await titleButton().click();
		await menuItem('Change model…').click();
		await expect.element(page.getByRole('option', { name: 'Model Two' })).toBeVisible();
	});

	it('moves changes and Create PR into the menu', async () => {
		const oncreatepr = vi.fn();
		render(ChatTopbar, props({ coding: task(), oncreatepr }));
		await titleButton().click();
		await expect.element(menuItem('Changes')).toBeVisible();
		await menuItem('Create pull request').click();
		expect(oncreatepr).toHaveBeenCalledOnce();
	});

	it('leaves the pull request to the menu when the canvas toggle needs the room', async () => {
		const coding = task({ prUrl: 'https://github.com/a/b/pull/42', prState: 'open' });
		const plain = render(ChatTopbar, props({ coding }));
		await expect.element(page.getByRole('link', { name: 'Open pull request #42' })).toBeVisible();
		plain.unmount();
		render(ChatTopbar, props({ coding, conversation: conv({ hasBoard: true }) }));
		await titleButton().click();
		await expect
			.element(menuItem('Open PR #42'))
			.toHaveAttribute('href', 'https://github.com/a/b/pull/42');
	});
});

describe('ChatTopbar on a wide screen', () => {
	beforeEach(() => page.viewport(1100, 800));

	it('shows the task details behind the title, without the phone rows', async () => {
		render(ChatTopbar, props({ coding: task(), codingEnvironmentName: 'Desktop' }));
		await titleButton().click();
		await expect
			.element(menuItem('Model and permissions…'))
			.toHaveTextContent('Claude Opus 5.5, high, Full access');
		await expect.element(menuItem('Copy branch')).toHaveTextContent('claude/water-shader');
		await expect.element(page.getByText('submarine-game')).toBeVisible();
		await expect.element(menuItem('Changes')).not.toBeInTheDocument();
	});

	it('opens the menu with the error from a failed status', async () => {
		render(ChatTopbar, props({ coding: task({ status: 'failed', lastError: 'Lost connection' }) }));
		await page.getByRole('button', { name: 'Failed, show details' }).click();
		await expect.element(page.getByText('The last run failed')).toBeVisible();
		await expect.element(page.getByText('Lost connection')).toBeVisible();
	});

	it('keeps the model picker in the header of a chat', async () => {
		render(ChatTopbar, props());
		await page.getByLabelText('Model: Model One').click();
		await expect.element(page.getByRole('option', { name: 'Model Two' })).toBeVisible();
	});
});
