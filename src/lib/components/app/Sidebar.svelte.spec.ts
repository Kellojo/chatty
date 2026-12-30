import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page as browserPage } from 'vitest/browser';
import '../../../routes/layout.css';
import type { Conversation } from '$lib/types.js';
import type { CodingConversationSummary } from '$lib/coding-environments.js';

vi.mock('$app/state', () => ({
	page: { params: { id: 'current' }, url: new URL('http://localhost/chat/current') },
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

const { default: Sidebar } = await import('./Sidebar.svelte');
const { serverActiveChats } = await import('$lib/state/chat-status.svelte.js');

const now = Date.now();
const coding = (patch: Partial<CodingConversationSummary>): CodingConversationSummary => ({
	projectTitle: 'ai-chat',
	status: 'idle',
	runStartedAt: null,
	diff: null,
	pullRequest: null,
	...patch
});
function conv(id: string, title: string, patch: Partial<Conversation> = {}): Conversation {
	return {
		id,
		kind: 'chat',
		origin: 'user',
		agentRun: null,
		title,
		providerId: 'p',
		modelId: 'anthropic/claude-opus-5-5',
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
		createdAt: now,
		updatedAt: now,
		...patch
	};
}

const conversations: Conversation[] = [
	conv('working-chat', 'Plan the Q3 roadmap', {
		preview: 'Start from the three bets we agreed on last week'
	}),
	conv('working-task', 'Sidebar status polish', {
		coding: coding({ status: 'running', runStartedAt: now - 97_000 })
	}),
	conv('needs-you', 'Migrate auth to passkeys', {
		coding: coding({ status: 'awaiting_input' })
	}),
	conv('agent-asks', 'Weekly inbox triage', {
		origin: 'dispatch',
		agentId: 'triage',
		agentRun: { id: 'run-1', status: 'awaiting_input' }
	}),
	conv('failed', 'Fix flaky e2e suite', { coding: coding({ status: 'failed' }) }),
	conv('unread-chat', 'Recipe ideas for the weekend', {
		preview: 'Here are five dishes you can prep on Friday evening'
	}),
	conv('unread-task', 'Add dark mode toggle', {
		coding: coding({ projectTitle: 'web-shop', pullRequest: { state: 'open' } })
	}),
	conv('current', 'The chat I have open'),
	conv('read-chat', 'Explain vector clocks', {
		pinned: true,
		preview: 'Each node keeps a counter per node it has heard from'
	}),
	conv('read-task', 'Refactor scheduler', {
		coding: coding({ projectTitle: 'scheduler', pullRequest: { state: 'merged' } })
	}),
	conv('stopped', 'Bump dependencies', {
		coding: coding({ projectTitle: 'homelab', status: 'interrupted' })
	}),
	conv('read-old', 'Trip packing list', { updatedAt: now - 3 * 86_400_000 })
];

const unreadIds = ['failed', 'unread-chat', 'unread-task'];

const SHOTS = import.meta.env.VITE_SIDEBAR_SHOTS as string | undefined;

/** The runner scales its iframe down to fit; undo that for full-size captures. */
function unscaleRunner() {
	const host = window.frameElement?.parentElement;
	if (!host) return;
	host.style.transform = 'none';
	host.setAttribute('data-scale', '1');
}

describe('Sidebar row states', () => {
	afterEach(() => {
		serverActiveChats.clear();
		document.documentElement.classList.remove('dark');
	});

	it('shows a task blocked on a question as needing you, though its stream is open', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('{}', { status: 404 }))
		);
		// The agent's run is still active while it waits, so the server reports a live stream.
		serverActiveChats.set('needs-you', now - 5_000);
		const screen = render(Sidebar, {
			user: { name: 'Ada Lovelace', email: 'ada@example.com', image: null, role: 'user' },
			conversations,
			hasMore: false,
			unreadIds,
			settledCount: 0,
			autoSettleDays: 14,
			onclose: () => {},
			onshowshortcuts: () => {}
		});
		const row = screen.container.querySelector('[data-conversation-id="needs-you"]');
		expect(row?.getAttribute('title')).toContain('Needs you');
		vi.unstubAllGlobals();
	});

	it('shows an agent run waiting on a question as needing you', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('{}', { status: 404 }))
		);
		// The run's turn ended with the question, so no stream is open.
		const screen = render(Sidebar, {
			user: { name: 'Ada Lovelace', email: 'ada@example.com', image: null, role: 'user' },
			conversations,
			hasMore: false,
			unreadIds,
			settledCount: 0,
			autoSettleDays: 14,
			onclose: () => {},
			onshowshortcuts: () => {}
		});
		const row = screen.container.querySelector('[data-conversation-id="agent-asks"]');
		expect(row?.getAttribute('title')).toContain('Needs you');
		expect(row?.textContent).toContain('Agent chat:');
		vi.unstubAllGlobals();
	});

	const touch = matchMedia('(pointer: coarse)').matches;
	for (const viewport of [
		{ name: 'desktop', width: 1000, height: 820 },
		{ name: 'mobile', width: 390, height: 820 }
	].filter((v) => !SHOTS || (v.name === 'mobile') === touch)) {
		for (const theme of ['light', 'dark'] as const) {
			it(`renders every state (${viewport.name}, ${theme})`, async () => {
				vi.stubGlobal(
					'fetch',
					vi.fn(async () => new Response('{}', { status: 404 }))
				);
				await browserPage.viewport(viewport.width, viewport.height);
				if (theme === 'dark') document.documentElement.classList.add('dark');
				document.body.className = 'bg-background text-foreground';
				serverActiveChats.set('working-chat', now - 12_000);
				const screen = render(Sidebar, {
					user: { name: 'Ada Lovelace', email: 'ada@example.com', image: null, role: 'user' },
					conversations,
					hasMore: false,
					unreadIds,
					settledCount: 0,
					autoSettleDays: 14,
					onclose: () => {},
					onshowshortcuts: () => {}
				});
				// The app gives the sidebar the full width on phones and the window's height.
				screen.container.style.height = `${viewport.height}px`;
				if (viewport.name === 'mobile') screen.container.classList.add('[&>aside]:w-full');
				const nav = screen.container.querySelector('nav');
				expect(nav).not.toBeNull();
				await new Promise((r) => setTimeout(r, 400));
				if (SHOTS) {
					unscaleRunner();
					await browserPage.screenshot({
						path: `${SHOTS}/${viewport.name}-${theme}.png`,
						scale: 'css',
						element: screen.container.querySelector('aside') as HTMLElement
					});
				}
				vi.unstubAllGlobals();
			});
		}
	}
});

describe('Sidebar inbox', () => {
	afterEach(() => vi.unstubAllGlobals());

	const snoozedChat = conv('snoozed', 'Renew passport', { snoozedUntil: now + 86_400_000 });
	function renderInbox() {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('{}', { status: 404 }))
		);
		return render(Sidebar, {
			user: { name: 'Ada Lovelace', email: 'ada@example.com', image: null, role: 'user' },
			conversations,
			hasMore: false,
			unreadIds,
			snoozed: [snoozedChat],
			settledCount: 0,
			autoSettleDays: 14,
			onclose: () => {},
			onshowshortcuts: () => {}
		});
	}
	/** The list as group headers and row ids, in order. */
	function listed(container: HTMLElement): string[] {
		return [
			...container.querySelectorAll('nav p, nav [data-group-toggle], nav a[data-conversation-id]')
		].map((el) =>
			el.tagName === 'A'
				? el.getAttribute('data-conversation-id')!
				: `# ${el.textContent!.replace(/\s+/g, ' ').trim()}`
		);
	}

	it('groups what needs you, pinned chats and the rest, and puts working ones last', async () => {
		serverActiveChats.set('working-chat', now - 12_000);
		const screen = renderInbox();
		expect(listed(screen.container)).toEqual([
			'# Needs you',
			'needs-you',
			'agent-asks',
			'failed',
			'# Pinned',
			'read-chat',
			'# Recent',
			'unread-chat',
			'unread-task',
			'current',
			'read-task',
			'stopped',
			'read-old',
			'# Working 2 conversations',
			'working-chat',
			'working-task'
		]);
		// The newest message stands in for the model on the second line.
		const row = screen.container.querySelector('[data-conversation-id="unread-chat"]');
		expect(row?.textContent).toContain('Here are five dishes');
		expect(row?.textContent).not.toContain('claude-opus-5-5');
		serverActiveChats.clear();
	});

	it("badges the rail's Inbox: solid for what needs you, quiet for unread", async () => {
		const inbox = (container: HTMLElement) => container.querySelector('[data-rail-inbox]');
		const screen = renderInbox();
		expect(inbox(screen.container)?.getAttribute('title')).toBe('Inbox · 3 need you');
		screen.unmount();
		const quiet = render(Sidebar, {
			user: { name: 'Ada Lovelace', email: 'ada@example.com', image: null, role: 'user' },
			conversations: conversations.filter((c) => unreadIds.includes(c.id) && c.id !== 'failed'),
			hasMore: false,
			unreadIds,
			settledCount: 0,
			autoSettleDays: 14,
			onclose: () => {},
			onshowshortcuts: () => {}
		});
		expect(inbox(quiet.container)?.getAttribute('title')).toMatch(/^Inbox · \d+ unread$/);
		expect(inbox(quiet.container)?.textContent).toContain('unread');
	});

	it('narrows the list with the filter chips', async () => {
		const screen = renderInbox();
		// Rows leaving fade out first, so the list is read until it settles.
		const chip = (name: RegExp) => screen.getByRole('button', { name });
		// What needs you leads the list already, so it has no chip of its own.
		await expect.element(chip(/^Needs you/)).not.toBeInTheDocument();
		await chip(/^Unread/).click();
		await expect.element(chip(/^Unread 3$/)).toHaveAttribute('aria-pressed', 'true');
		await expect
			.poll(() => listed(screen.container))
			.toEqual(['# Needs you', 'failed', '# Recent', 'unread-chat', 'unread-task']);
		await chip(/^Later/).click();
		await expect.poll(() => listed(screen.container)).toEqual(['snoozed']);
		await chip(/^All$/).click();
		await expect.poll(() => listed(screen.container)).toContain('# Recent');
	});

	it('folds the Working group away, keeping its count', async () => {
		localStorage.removeItem('chatty.sidebar.workingOpen');
		serverActiveChats.set('working-chat', now - 12_000);
		const screen = renderInbox();
		const header = screen.getByRole('button', { name: /^Working 2 conversations/ });
		await expect.element(header).toHaveAttribute('aria-expanded', 'true');
		await header.click();
		await expect.element(header).toHaveAttribute('aria-expanded', 'false');
		await expect
			.poll(() => listed(screen.container).slice(-2))
			.toEqual(['read-old', '# Working 2 conversations']);
		expect(localStorage.getItem('chatty.sidebar.workingOpen')).toBe('0');
		await header.click();
		await expect.poll(() => listed(screen.container).at(-1)).toBe('working-task');
		localStorage.removeItem('chatty.sidebar.workingOpen');
		serverActiveChats.clear();
	});
});

describe('Sidebar projects', () => {
	const FOLDED = 'chatty.sidebar.foldedProjects';
	afterEach(() => {
		vi.unstubAllGlobals();
		localStorage.removeItem(FOLDED);
		document.documentElement.classList.remove('dark');
	});

	const task = (
		id: string,
		title: string,
		preview: string,
		age: number,
		patch: Partial<CodingConversationSummary>
	) => conv(id, title, { preview, updatedAt: now - age * 60_000, coding: coding(patch) });
	const running = (projectTitle: string, minutes: number) => ({
		projectTitle,
		status: 'running' as const,
		runStartedAt: now - minutes * 60_000
	});
	const tasks = [
		task('trailer', 'Slopquest trailer for Lahi', "Good, then I'll keep Gary", 90, {
			projectTitle: 'Slopquest',
			status: 'interrupted'
		}),
		task('design', 'Multiplayer Robot Roguelike Design', 'Three biomes to start with', 95, {
			projectTitle: 'Slopquest',
			status: 'idle'
		}),
		conv('trip', 'Trip packing list', { preview: 'Do not forget the adapters' }),
		task('notes', 'Slopquest quick notes', 'The note watch reached its two-hour limit', 1, {
			projectTitle: 'Slopquest',
			status: 'waiting'
		}),
		task('store', 'Asset Store Listing Improvements', "don't want external assets", 2, {
			...running('Asset Store', 7)
		}),
		task('netcode', 'Slopquest netcode and prediction', 'The browser takes the simple path', 3, {
			...running('Slopquest', 22)
		}),
		task('models', 'LM Studio Neutrino 2 Model List', 'do 1', 4, {
			projectTitle: 'lmstudio-tools',
			status: 'waiting'
		})
	];

	function renderTasks(conversations = tasks, unreadIds: string[] = []) {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('{}', { status: 404 }))
		);
		return render(Sidebar, {
			user: { name: 'Ada Lovelace', email: 'ada@example.com', image: null, role: 'user' },
			conversations,
			hasMore: false,
			unreadIds,
			settledCount: 804,
			autoSettleDays: 14,
			onclose: () => {},
			onshowshortcuts: () => {}
		});
	}
	/** Row ids and project headers, in order. */
	const listed = (container: HTMLElement) =>
		[...container.querySelectorAll('nav [data-project-toggle], nav a[data-conversation-id]')].map(
			(el) =>
				el.getAttribute('data-conversation-id') ??
				`# ${el.textContent!.replace(/\s+/g, ' ').trim()}`
		);

	it('groups a project within Recent and within Working, only when it has several there', async () => {
		const screen = renderTasks();
		expect(listed(screen.container)).toEqual([
			'# Slopquest 2',
			'trailer',
			'design',
			'trip',
			// Working
			'# Slopquest 2',
			'notes',
			'netcode',
			'store',
			'models'
		]);
		screen.unmount();
		// One task in each section is no group.
		const single = renderTasks(tasks.filter((c) => c.id !== 'netcode' && c.id !== 'design'));
		expect(single.container.querySelector('[data-project-toggle]')).toBeNull();
	});

	it("folds a section's project into one row and remembers it", async () => {
		const screen = renderTasks();
		const header = screen.getByRole('button', {
			name: /^Slopquest, 2 tasks, 1 working, 1 waiting/
		});
		await expect.element(header).toHaveAttribute('aria-expanded', 'true');
		await header.click();
		await expect.element(header).toHaveAttribute('aria-expanded', 'false');
		await expect
			.poll(() => listed(screen.container))
			.toEqual([
				// The one in Recent stays open.
				'# Slopquest 2',
				'trailer',
				'design',
				'trip',
				expect.stringMatching(/Working .*Quick notes · Netcode/),
				'store',
				'models'
			]);
		screen.unmount();
		const again = renderTasks();
		const restored = again.getByRole('button', { name: /^Slopquest, 2 tasks, 1 working/ });
		await expect.element(restored).toHaveAttribute('aria-expanded', 'false');
		await restored.click();
		await expect.poll(() => listed(again.container)).toContain('netcode');
		expect(localStorage.getItem(FOLDED)).toBe('[]');
	});

	it("shows a folded project's finished reply first, or when it last changed", async () => {
		localStorage.setItem(FOLDED, '["project:Recent:Slopquest"]');
		const unread = renderTasks(tasks, ['trailer']);
		const header = () => document.querySelector('[data-project-toggle]')!.textContent;
		await expect.poll(header).toMatch(/Done/);
		unread.unmount();
		renderTasks();
		await expect.poll(() => document.querySelector('[data-project-toggle] time')).not.toBeNull();
	});

	// Screenshots: `VITE_SIDEBAR_SHOTS=<dir> pnpm exec vitest run --project client Sidebar.svelte -t shoots`.
	for (const { name, width, dark, folded } of [
		{ name: 'open-dark', width: 1000, dark: true, folded: false },
		{ name: 'folded-dark', width: 1000, dark: true, folded: true },
		{ name: 'open-light', width: 1000, dark: false, folded: false },
		{ name: 'folded-light', width: 1000, dark: false, folded: true },
		{ name: 'open-mobile', width: 390, dark: true, folded: false },
		{ name: 'folded-mobile', width: 390, dark: true, folded: true }
	]) {
		it.runIf(SHOTS)(`shoots a project (${name})`, async () => {
			await browserPage.viewport(width, 820);
			document.documentElement.classList.toggle('dark', dark);
			document.body.className = 'bg-background text-foreground';
			if (folded) {
				localStorage.setItem(FOLDED, '["project:Recent:Slopquest","project:Working:Slopquest"]');
			}
			const screen = renderTasks();
			screen.container.style.height = '820px';
			if (width < 768) screen.container.querySelector('aside')!.style.width = '100%';
			await new Promise((r) => setTimeout(r, 700));
			expect(screen.container.querySelectorAll('[data-project-toggle]').length).toBe(2);
			unscaleRunner();
			await browserPage.screenshot({
				path: `${SHOTS}/project-${name}.png`,
				scale: 'css',
				element: screen.container.querySelector('aside') as HTMLElement
			});
		});
	}
});

describe('Sidebar paging', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('keeps rows paged in by scrolling when the first page is refreshed', async () => {
		const base = [conv('a', 'First'), conv('b', 'Second')];
		const older = [
			conv('c', 'Third', { updatedAt: now - 30 * 86_400_000 }),
			conv('d', 'Fourth', { updatedAt: now - 31 * 86_400_000 })
		];
		const requests: string[] = [];
		vi.stubGlobal(
			'fetch',
			vi.fn(async (input: RequestInfo | URL) => {
				const url = String(input);
				if (!url.startsWith('/api/conversations?')) return new Response('{}', { status: 404 });
				requests.push(url);
				// The refetched range shows a row renamed since it was first paged in.
				const rows = url.includes('limit=')
					? [older[0], { ...older[1], title: 'Fourth, renamed' }]
					: older;
				return new Response(JSON.stringify({ conversations: rows, hasMore: false }));
			})
		);
		const props = {
			user: { name: 'Ada Lovelace', email: 'ada@example.com', image: null, role: 'user' },
			conversations: base,
			hasMore: true,
			unreadIds: [],
			settledCount: 0,
			autoSettleDays: 14,
			onclose: () => {},
			onshowshortcuts: () => {}
		};
		const screen = render(Sidebar, props);
		const row = (id: string) => screen.container.querySelector(`[data-conversation-id="${id}"]`);
		await vi.waitFor(() => expect(row('d')).not.toBeNull());
		expect(requests).toEqual(['/api/conversations?offset=2']);

		// A sidebar refresh: same first page, new array.
		await screen.rerender({ ...props, conversations: base.map((c) => ({ ...c })) });
		expect(row('c')).not.toBeNull();
		await vi.waitFor(() => expect(row('d')?.textContent).toContain('Fourth, renamed'));
		expect(requests).toEqual([
			'/api/conversations?offset=2',
			'/api/conversations?offset=2&limit=2'
		]);
	});
});

describe('Sidebar usage limits', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		document.documentElement.classList.remove('dark');
	});

	const HOUR = 3_600_000;
	type Windows = [label: string, used: number, resetsIn: number][];
	const account = (provider: string, email: string, windows: Windows) => ({
		key: `env:${provider}:${email}`,
		environmentId: 'env',
		environmentName: 'Workstation',
		provider,
		accountLabel: provider,
		accountEmail: email,
		accountPlan: 'Max',
		checkedAt: now - 4 * 60_000,
		resetCredits: null,
		windows: windows.map(([windowLabel, usedPercent, resetsIn]) => ({
			environmentId: 'env',
			accountId: email,
			provider,
			accountLabel: provider,
			accountEmail: email,
			accountPlan: 'Max',
			windowId: windowLabel,
			windowKind: 'other',
			windowLabel,
			usedPercent,
			resetsAt: now + resetsIn,
			checkedAt: now - 4 * 60_000
		}))
	});
	const claude = account('claudeAgent', 'ada@example.com', [
		['5-hour session', 38, 2.2 * HOUR],
		['Weekly', 29, 50 * HOUR]
	]);
	const codex = account('codex', 'ada@example.com', [['Weekly', 56, 70 * HOUR]]);

	async function renderRail(
		accounts: unknown[],
		remaining: number,
		{ role = 'admin', height = 820, dark = true, services = [] as unknown[] } = {}
	) {
		const fetched: string[] = [];
		vi.stubGlobal(
			'fetch',
			vi.fn(async (input: RequestInfo | URL) => {
				const url = String(input);
				fetched.push(url);
				if (url === '/api/coding-environments/limits') return Response.json({ accounts });
				if (url === '/api/providers/balances')
					return Response.json({
						budgets: [{ providerId: 'or', name: 'OpenRouter', scope: 'account', remaining }],
						services
					});
				return new Response('{}', { status: 404 });
			})
		);
		await browserPage.viewport(1000, height);
		document.documentElement.classList.toggle('dark', dark);
		document.body.className = 'bg-background text-foreground';
		const screen = render(Sidebar, {
			user: { name: 'Ada Lovelace', email: 'ada@example.com', image: null, role },
			conversations,
			hasMore: false,
			unreadIds,
			settledCount: 0,
			autoSettleDays: 14,
			onclose: () => {},
			onshowshortcuts: () => {}
		});
		screen.container.style.height = `${height}px`;
		const labels = () =>
			[...screen.container.querySelectorAll('[data-rail-limits] a')].map((a) =>
				a.getAttribute('aria-label')
			);
		return { screen, labels, fetched };
	}

	/** Run with `--browser.ui=false`, so the page isn't scaled and the pointer stays put. */
	async function shoot(name: string) {
		if (!SHOTS) return;
		await new Promise((r) => setTimeout(r, 700));
		// The cards open over the inbox, so the sidebar's box includes them.
		await browserPage.screenshot({
			path: `${SHOTS}/limits-${name}.png`,
			scale: 'css',
			element: document.querySelector('aside') as HTMLElement
		});
	}

	for (const dark of [true, false]) {
		it(`shows each plan and the balance, with a card on hover (${dark ? 'dark' : 'light'})`, async () => {
			const { screen, labels } = await renderRail([claude, codex], 12.4, { dark });
			await expect
				.poll(labels)
				.toEqual([
					expect.stringMatching(/^Codex: 44% left, resets/),
					expect.stringMatching(/^Claude: 62% left, resets in 2h/),
					'OpenRouter: $12.40 left'
				]);
			await screen.getByRole('link', { name: /^Claude: 62%/ }).hover();
			await expect.element(browserPage.getByText('5-hour session')).toBeVisible();
			await expect.element(browserPage.getByText('71% left')).toBeVisible();
			await shoot(`hover-${dark ? 'dark' : 'light'}`);
		});
	}

	it("shows a service's credits next to the balance, with a card on hover", async () => {
		const { screen, labels } = await renderRail([claude], 4.99, {
			services: [
				{
					service: 'firecrawl',
					name: 'Firecrawl',
					unit: 'credit',
					remaining: 873,
					plan: 1000,
					periodEnd: '2027-01-01T00:00:00Z'
				}
			]
		});
		await expect
			.poll(labels)
			.toEqual([
				expect.stringMatching(/^Claude: 62% left/),
				'OpenRouter: $4.99 left',
				'Firecrawl: 873 credits left'
			]);
		const tile = screen.getByRole('link', { name: /^Firecrawl/ });
		await expect.element(tile).toHaveAttribute('href', '/settings/services');
		await tile.hover();
		await expect.element(browserPage.getByText(/^Renews .*2027/)).toBeVisible();
		await shoot('services');
	});

	it('groups several services in one tile, and warns when one is out of credits', async () => {
		const { screen, labels } = await renderRail([claude], 4.99, {
			services: [
				{
					service: 'firecrawl',
					name: 'Firecrawl',
					unit: 'credit',
					remaining: 873,
					plan: 1000,
					periodEnd: '2027-01-01T00:00:00Z'
				},
				{
					service: 'brave',
					name: 'Brave',
					unit: 'search',
					remaining: 1240,
					plan: 2000,
					periodEnd: null
				},
				{ service: 'perplexity', name: 'Perplexity', spent: 'credits' }
			]
		});
		await expect
			.poll(labels)
			.toEqual([
				expect.stringMatching(/^Claude: 62% left/),
				'Web services. Perplexity: Out of credits. Firecrawl: 873 credits left. Brave: 1,240 searches left',
				'OpenRouter: $4.99 left'
			]);
		await screen.getByRole('link', { name: /^Web services/ }).hover();
		await expect.element(browserPage.getByText('Out of credits')).toBeVisible();
		await shoot('spent');
	});

	it('keeps tiles inside the rail and collapses them in a short window', async () => {
		const low = account('codex', 'ada@example.com', [['Weekly', 82, 70 * HOUR]]);
		const { screen, labels } = await renderRail([claude, low], 0.64, { height: 640 });
		await expect.poll(() => labels().length).toBe(2);
		expect(labels()[0]).toContain('Codex: 18% left');
		expect(labels()[1]).toContain('OpenRouter: $0.64 left, running low');
		const rail = screen.container.querySelector('nav[aria-label="Workspace"]')!;
		expect(rail.scrollHeight).toBeLessThanOrEqual(rail.clientHeight);
		await shoot('short');
	});

	it('marks used-up and outdated plans, and folds extra ones into "+N"', async () => {
		const { screen, labels } = await renderRail(
			[
				account('codex', 'ada@example.com', [['5-hour session', 100, 0.62 * HOUR]]),
				account('claudeAgent', 'work@example.com', [['Weekly', 85, 30 * HOUR]]),
				claude,
				account('cursor', 'ada@example.com', [['Monthly', 19, 300 * HOUR]]),
				account('grok', 'ada@example.com', [['Weekly', 91, -0.2 * HOUR]])
			],
			140,
			{ height: 900 }
		);
		await expect.poll(() => labels().length).toBe(5);
		expect(labels()[0]).toMatch(/^Codex: 0% left, resets in 3\dm/);
		expect(labels()[1]).toContain('Claude (work@example.com): 15% left');
		expect(labels()[4]).toMatch(/^2 more\. .*Grok: outdated/);
		const rail = screen.container.querySelector('nav[aria-label="Workspace"]')!;
		expect(rail.scrollHeight).toBeLessThanOrEqual(rail.clientHeight);
		await screen.getByRole('link', { name: /^2 more/ }).hover();
		await expect.element(browserPage.getByText('Waiting for sync')).toBeVisible();
		await shoot('many');
	});

	it('never asks for balances as a regular user', async () => {
		const { labels, fetched } = await renderRail([claude], 12.4, { role: 'user' });
		await expect.poll(() => labels().length).toBe(1);
		expect(fetched).not.toContain('/api/providers/balances');
	});

	it('flags the Usage item when there is no room for any tile', async () => {
		const low = account('codex', 'ada@example.com', [['Weekly', 82, 70 * HOUR]]);
		const { screen, labels } = await renderRail([low], 12, { height: 480 });
		const usage = screen.container.querySelector('nav[aria-label="Workspace"] a[href="/usage"]');
		await expect.poll(() => usage?.getAttribute('title')).toBe('Usage · a limit is running low');
		expect(labels()).toEqual([]);
	});
});
