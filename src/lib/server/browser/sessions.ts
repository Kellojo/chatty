// Browser sessions for the browser tools: one isolated browser context per chat
// in a shared remote Chromium (docker/browser/server.mjs, see
// docker-compose.yml), reached with playwright-core.
//
// Each context sends all traffic through Chatty's egress proxy (egressProxy.ts),
// so pages can only reach what `fetch` may. Sessions close after a few idle
// minutes (watching one in the preview counts as use), and are capped per user
// and overall.
//
// The live preview attaches viewers to a session's tab: frames come from
// Playwright's screencast, and a viewer that takes control sends mouse and
// keyboard input while the model's browser tools wait for it to hand back.

import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Browser, BrowserContext, Locator, Page } from 'playwright-core';
import type {
	CodingPreviewTab,
	PreviewController,
	PreviewStreamEvent
} from '$lib/coding-preview.js';
import { config } from '../config.js';
import { createLogger } from '../logger.js';
import { trackDownloads, type PendingDownload } from './downloads.js';
import {
	policyFromConfig,
	proxyBindHost,
	REFUSAL_HEADER,
	startEgressProxy,
	type EgressProxy
} from './egressProxy.js';
import { checkWebUrl, redactSecrets } from './snapshot.js';

const log = createLogger('browser');

const IDLE_MS = 5 * 60_000;
const SWEEP_MS = 60_000;
const CONNECT_TIMEOUT_MS = 20_000;
const ACTION_TIMEOUT_MS = 10_000;
export const NAVIGATION_TIMEOUT_MS = 30_000;
/** No single tool call takes longer than this, whatever the page does. */
const CALL_DEADLINE_MS = 90_000;
/** Calls Playwright doesn't time out on its own (title, input). */
const QUICK_TIMEOUT_MS = 5_000;

/** `promise`, or `fallback` once it takes longer than `ms`. */
export function within<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	return Promise.race([
		promise.catch(() => fallback),
		new Promise<T>((resolve) => {
			timer = setTimeout(() => resolve(fallback), ms);
		})
	]).finally(() => clearTimeout(timer));
}
const VIEWPORT = { width: 1280, height: 800 };
/** The browser's virtual display (docker/browser/server.mjs): its window fits on it, as on a desk. */
const SCREEN = { width: 1920, height: 1080 };
const MAX_TABS = 8;
const MAX_VIEWERS_PER_USER = 4;
const FRAME_QUALITY = 80;
/** How long the agent's cursor takes to glide to a spot in the preview (see AgentCursor.svelte). */
const CURSOR_GLIDE_MS = 160;
/** The ripple shows this long before the click lands. */
const CURSOR_CLICK_LEAD_MS = 40;
const CURSOR_LOCATE_TIMEOUT_MS = 1_000;

export class BrowserUnavailableError extends Error {}

export function isBrowserConfigured(): boolean {
	return !!config.BROWSER_WS_URL;
}

// ---------------------------------------------------------------------------
// The shared browser and the egress proxy, started on first use.

let proxy: Promise<EgressProxy> | null = null;
let browser: Promise<Browser> | null = null;
/** The proxy's URL as the browser reaches it, once it runs. */
let proxyUrl: string | null = null;

function ensureProxy(): Promise<EgressProxy> {
	proxy ??= Promise.all([proxyBindHost(), policyFromConfig()])
		.then(async ([host, policy]) => {
			const started = await startEgressProxy(host, config.BROWSER_PROXY_PORT, policy);
			proxyUrl = `http://${host.includes(':') ? `[${host}]` : host}:${started.port}`;
			log.info('Browser egress proxy listening', { url: proxyUrl });
			return started;
		})
		.catch((e: unknown) => {
			proxy = null;
			const reason = e instanceof Error ? e.message : String(e);
			log.error('Browser egress proxy could not start', {
				error: reason,
				hint: 'BROWSER_PROXY_HOST must be an address of this host that the browser can reach'
			});
			throw new BrowserUnavailableError(`the browser's network proxy could not start (${reason})`);
		});
	return proxy;
}

function proxyServer(): string {
	if (!proxyUrl) throw new BrowserUnavailableError("the browser's network proxy is not running");
	return proxyUrl;
}

async function ensureBrowser(): Promise<Browser> {
	if (!config.BROWSER_WS_URL) throw new BrowserUnavailableError('the browser is not set up');
	await ensureProxy();
	const endpoint = config.BROWSER_WS_URL;
	const server = proxyServer();
	// Loaded on first use: it is large, and most servers start without needing it.
	browser ??= import('playwright-core')
		.then(({ chromium }) =>
			chromium.connect(endpoint, {
				timeout: CONNECT_TIMEOUT_MS,
				headers: {
					// Launch-wide too, so nothing the browser starts goes around the proxy.
					'x-playwright-launch-options': JSON.stringify({
						headless: true,
						proxy: { server, bypass: '<-loopback>' }
					})
				}
			})
		)
		.then(
			(b) => {
				b.on('disconnected', () => {
					browser = null;
					for (const session of [...sessions.values()]) void dropSession(session, 'restart');
				});
				return b;
			},
			(e: unknown) => {
				browser = null;
				const reason = e instanceof Error ? e.message.split('\n')[0] : String(e);
				log.warn('Could not connect to the browser', { error: reason });
				throw new BrowserUnavailableError(`could not reach the browser (${reason})`);
			}
		);
	return browser;
}

// ---------------------------------------------------------------------------
// One-off render pages (canvas screenshots): a fresh context per call, closed after it, apart
// from the chats' sessions and their caps. They have no network access: pages the model wrote must
// not send anything out, so whatever they show is inline.

/** Runs `fn` on a new page in its own context, closed afterwards. */
export async function withRenderPage<T>(
	opts: {
		width: number;
		height: number;
		colorScheme: 'light' | 'dark';
		/** Picture pixels per CSS pixel (default 1). */
		deviceScaleFactor?: number;
	},
	fn: (page: Page) => Promise<T>
): Promise<T> {
	const b = await ensureBrowser();
	const context = await b.newContext({
		viewport: { width: opts.width, height: opts.height },
		colorScheme: opts.colorScheme,
		deviceScaleFactor: opts.deviceScaleFactor ?? 1,
		proxy: { server: proxyServer(), bypass: '<-loopback>' },
		offline: true,
		acceptDownloads: false,
		serviceWorkers: 'block'
	});
	context.setDefaultTimeout(ACTION_TIMEOUT_MS);
	context.setDefaultNavigationTimeout(NAVIGATION_TIMEOUT_MS);
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		const page = await context.newPage();
		return await Promise.race([
			fn(page),
			new Promise<never>((_, reject) => {
				timer = setTimeout(
					() => reject(new BrowserUnavailableError('rendering took too long')),
					CALL_DEADLINE_MS
				);
			})
		]);
	} finally {
		clearTimeout(timer);
		await context.close().catch(() => undefined);
	}
}

// ---------------------------------------------------------------------------
// Sessions and tabs.

interface Tab {
	id: string;
	page: Page;
	status: CodingPreviewTab['status'];
	error: string | null;
	navigations: number;
	wentBack: boolean;
}

interface Viewer {
	id: string;
	userId: string;
	tabId: string;
	size: { width: number; height: number };
	handlers: ViewerHandlers;
	/** Waiting for the page to ack the last frame; newer frames replace `pending`. */
	inFlight: boolean;
	pending: Buffer | null;
	viewport: { width: number; height: number } | null;
	ended: boolean;
}

interface Screencast {
	size: { width: number; height: number };
	stop: () => Promise<void>;
}

export interface BrowserSession {
	readonly key: string;
	readonly userId: string;
	context: BrowserContext;
	tabs: Map<string, Tab>;
	activeTabId: string | null;
	lastUsed: number;
	/** Model tool calls in progress. */
	agentCalls: number;
	/** The viewer driving the page; the model's tools wait while one is. */
	controller: string | null;
	viewers: Map<string, Viewer>;
	screencasts: Map<string, Screencast>;
	/** Pending screencast changes per tab, run in order. */
	screencastQueue: Map<string, Promise<void>>;
	/** Files the pages downloaded, until a tool call saves them. */
	downloads: PendingDownload[];
	/** Serializes model tool calls: two turns clicking in one tab race each other. */
	queue: Promise<unknown>;
	closed: boolean;
}

const sessions = new Map<string, BrowserSession>();
let sweeper: ReturnType<typeof setInterval> | null = null;

function startSweeper(): void {
	if (sweeper) return;
	sweeper = setInterval(() => {
		const now = Date.now();
		for (const session of [...sessions.values()]) {
			if (session.viewers.size > 0 || session.agentCalls > 0) continue;
			if (now - session.lastUsed > IDLE_MS) void dropSession(session, 'idle');
		}
		if (sessions.size === 0 && sweeper) {
			clearInterval(sweeper);
			sweeper = null;
		}
	}, SWEEP_MS);
	sweeper.unref?.();
}

function busy(session: BrowserSession): boolean {
	return session.agentCalls > 0 || session.viewers.size > 0;
}

/** Makes room for a new session of `userId`, evicting idle ones; throws when it can't. */
async function makeRoom(userId: string): Promise<void> {
	const lru = (list: BrowserSession[]) =>
		list.filter((s) => !busy(s)).sort((a, b) => a.lastUsed - b.lastUsed)[0];
	const own = [...sessions.values()].filter((s) => s.userId === userId);
	// Sessions still opening count too, so chats opening at once can't overshoot.
	const ownOpening = [...opening.values()].filter((o) => o.userId === userId).length - 1;
	if (own.length + ownOpening >= config.BROWSER_MAX_SESSIONS_PER_USER) {
		const victim = lru(own);
		if (!victim) {
			throw new BrowserUnavailableError(
				'your other chats are using all of your browser sessions right now; try again shortly'
			);
		}
		await dropSession(victim, 'evicted');
	}
	if (sessions.size + opening.size - 1 >= config.BROWSER_MAX_SESSIONS) {
		const victim = lru([...sessions.values()]);
		if (!victim) throw new BrowserUnavailableError('the browser is busy; try again shortly');
		await dropSession(victim, 'evicted');
	}
}

/** Sessions being opened, by chat; `makeRoom` counts them (the caller's own included). */
const opening = new Map<string, { userId: string; promise: Promise<BrowserSession> }>();

/** The chat's session, opened when it has none. */
export async function getSession(key: string, userId: string): Promise<BrowserSession> {
	const existing = sessions.get(key);
	if (existing && !existing.closed) {
		if (existing.userId !== userId) throw new BrowserUnavailableError('not your browser');
		existing.lastUsed = Date.now();
		return existing;
	}
	const pending = opening.get(key);
	if (pending) {
		if (pending.userId !== userId) throw new BrowserUnavailableError('not your browser');
		return pending.promise;
	}
	const entry = { userId, promise: Promise.resolve(null as unknown as BrowserSession) };
	opening.set(key, entry);
	entry.promise = openSession(key, userId).finally(() => opening.delete(key));
	return entry.promise;
}

async function openSession(key: string, userId: string): Promise<BrowserSession> {
	const b = await ensureBrowser();
	await makeRoom(userId);
	const context = await b.newContext({
		viewport: VIEWPORT,
		screen: SCREEN,
		timezoneId: config.TZ,
		proxy: { server: proxyServer(), bypass: '<-loopback>' },
		acceptDownloads: true
	});
	context.setDefaultTimeout(ACTION_TIMEOUT_MS);
	context.setDefaultNavigationTimeout(NAVIGATION_TIMEOUT_MS);
	const session: BrowserSession = {
		key,
		userId,
		context,
		tabs: new Map(),
		activeTabId: null,
		lastUsed: Date.now(),
		agentCalls: 0,
		controller: null,
		viewers: new Map(),
		screencasts: new Map(),
		screencastQueue: new Map(),
		downloads: [],
		queue: Promise.resolve(),
		closed: false
	};
	// Popups and target=_blank links become tabs the preview can switch to.
	context.on('page', (page) => {
		if (session.closed) return;
		if (session.tabs.size >= MAX_TABS) {
			void page.close().catch(() => undefined);
			return;
		}
		const tab = addTab(session, page);
		session.activeTabId = tab.id;
		emit(session, { type: 'popup', tabId: tab.id });
	});
	context.on('close', () => void dropSession(session, 'restart'));
	sessions.set(key, session);
	startSweeper();
	return session;
}

function addTab(session: BrowserSession, page: Page): Tab {
	const tab: Tab = {
		id: randomUUID(),
		page,
		status: 'idle',
		error: null,
		navigations: 0,
		wentBack: false
	};
	session.tabs.set(tab.id, tab);
	trackDownloads(page, session.downloads);
	page.on('framenavigated', (frame) => {
		if (frame !== page.mainFrame()) return;
		tab.status = 'loading';
		tab.error = null;
		// The blank page a tab starts on isn't something to go back to.
		if (frame.url() !== 'about:blank') tab.navigations++;
	});
	page.on('load', () => {
		tab.status = 'ready';
	});
	page.on('close', () => {
		session.tabs.delete(tab.id);
		for (const viewer of [...session.viewers.values()]) {
			if (viewer.tabId === tab.id)
				endViewer(session, viewer, { type: 'end', reason: 'gone', message: 'This tab was closed' });
		}
		if (session.activeTabId === tab.id)
			session.activeTabId = [...session.tabs.keys()].at(-1) ?? null;
	});
	return tab;
}

/** The tab the model works in, opened when there is none. */
export async function activeTab(session: BrowserSession): Promise<Tab> {
	const current = session.activeTabId ? session.tabs.get(session.activeTabId) : undefined;
	if (current) return current;
	// context.on('page') registers it and makes it active.
	const page = await session.context.newPage();
	const tab = [...session.tabs.values()].find((t) => t.page === page) ?? addTab(session, page);
	session.activeTabId = tab.id;
	return tab;
}

export function listTabs(session: BrowserSession): Tab[] {
	return [...session.tabs.values()];
}

export async function newTab(session: BrowserSession): Promise<Tab> {
	if (session.tabs.size >= MAX_TABS) throw new Error(`at most ${MAX_TABS} tabs can be open`);
	const page = await session.context.newPage();
	const tab = [...session.tabs.values()].find((t) => t.page === page) ?? addTab(session, page);
	session.activeTabId = tab.id;
	return tab;
}

export function selectTab(session: BrowserSession, tabId: string): Tab {
	const tab = session.tabs.get(tabId);
	if (!tab) throw new Error(`no tab ${tabId}`);
	session.activeTabId = tab.id;
	return tab;
}

/** Navigates and records how it went for the preview's tab list. */
export async function navigate(tab: Tab, url: string): Promise<void> {
	tab.status = 'loading';
	try {
		const response = await tab.page.goto(url, { waitUntil: 'domcontentloaded' });
		if (response?.headers()[REFUSAL_HEADER]) {
			// Same wording as a refused HTTPS tunnel (see describeBrowserError).
			throw new Error(`net::ERR_TUNNEL_CONNECTION_FAILED at ${url}`);
		}
		// Give scripts a moment to render; pages that keep polling never go idle.
		await tab.page.waitForLoadState('load', { timeout: 3_000 }).catch(() => undefined);
		// Single-page apps fetch their content after `load` (else the model reads a spinner).
		await tab.page.waitForLoadState('networkidle', { timeout: 2_000 }).catch(() => undefined);
		tab.status = 'ready';
	} catch (e) {
		// The address was a file: the tab stays where it was and the file is collected.
		if (e instanceof Error && e.message.includes('Download is starting')) {
			tab.status = 'ready';
			return;
		}
		tab.status = 'failed';
		tab.error = e instanceof Error ? e.message.split('\n')[0] : String(e);
		throw e;
	}
}

export async function goBack(tab: Tab): Promise<boolean> {
	const response = await tab.page.goBack({ waitUntil: 'domcontentloaded' });
	if (response !== null) tab.wentBack = true;
	return response !== null;
}

export function tabInfo(tab: Tab): CodingPreviewTab {
	return {
		tabId: tab.id,
		url: tab.page.url() === 'about:blank' ? null : tab.page.url(),
		title: null,
		status: tab.status,
		error: tab.error,
		canGoBack: tab.navigations > 1,
		canGoForward: tab.wentBack
	};
}

/** Fields whose values must never reach the model. */
const SECRET_FIELDS =
	'input[type="password" i], input[autocomplete~="current-password" i], ' +
	'input[autocomplete~="new-password" i], input[autocomplete~="one-time-code" i]';

/** The values typed into the page's password fields, in every frame. */
async function secretValues(page: Page): Promise<string[]> {
	const perFrame = await Promise.all(
		page.frames().map((frame) =>
			within(
				frame.$$eval(SECRET_FIELDS, (inputs) =>
					inputs.map((i) => (i as HTMLInputElement).value).filter(Boolean)
				),
				QUICK_TIMEOUT_MS,
				[] as string[]
			)
		)
	);
	return perFrame.flat();
}

/**
 * The page (or one element of it, by ref) as an aria snapshot with element refs,
 * with password values masked. Every snapshot the model gets goes through here.
 */
export async function pageSnapshot(
	page: Page,
	options: { ref?: string; depth?: number } = {}
): Promise<string> {
	const target = options.ref ? page.getByRef(options.ref) : page;
	const [snapshot, secrets] = await Promise.all([
		target.ariaSnapshot({ mode: 'ai', depth: options.depth, timeout: 10_000 }),
		secretValues(page)
	]);
	return redactSecrets(snapshot, secrets);
}

/** Tab info with titles, for the preview's tab list. */
export async function describeTabs(key: string, userId: string): Promise<CodingPreviewTab[]> {
	const session = sessions.get(key);
	if (!session || session.closed || session.userId !== userId) return [];
	session.lastUsed = Date.now();
	return Promise.all(
		listTabs(session).map(async (tab) => ({
			...tabInfo(tab),
			title: (await within(tab.page.title(), QUICK_TIMEOUT_MS, '')) || null
		}))
	);
}

/**
 * Runs a model tool call on the chat's session: one at a time per chat, and not
 * while someone in the preview has taken control.
 */
export async function withSession<T>(
	key: string,
	userId: string,
	fn: (session: BrowserSession) => Promise<T>
): Promise<T> {
	const session = await getSession(key, userId);
	const run = async () => {
		if (session.closed)
			throw new BrowserUnavailableError('the browser was closed; open the page again');
		if (session.controller) {
			throw new BrowserUnavailableError(
				'the user has taken control of the browser in the preview. Do not wait or retry: end ' +
					'your turn and continue when the user tells you they handed control back'
			);
		}
		session.agentCalls++;
		broadcastControl(session);
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			// A page stuck in a script hangs calls without timeouts of their own (title,
			// keyboard). Past the deadline the chat's browser is thrown away, so it can't
			// hold the queue and a session slot forever.
			const deadline = new Promise<never>((_, reject) => {
				timer = setTimeout(() => {
					void dropSession(session, 'restart');
					reject(new BrowserUnavailableError('the page stopped responding; the browser was reset'));
				}, CALL_DEADLINE_MS);
			});
			return await Promise.race([fn(session), deadline]);
		} finally {
			clearTimeout(timer);
			session.agentCalls--;
			session.lastUsed = Date.now();
			broadcastControl(session);
		}
	};
	const result = session.queue.then(run, run);
	session.queue = result.catch(() => undefined);
	return result;
}

async function dropSession(
	session: BrowserSession,
	why: 'idle' | 'evicted' | 'restart' | 'closed'
): Promise<void> {
	if (session.closed) return;
	session.closed = true;
	if (sessions.get(session.key) === session) sessions.delete(session.key);
	const message =
		why === 'idle'
			? 'The browser closed after a few idle minutes'
			: why === 'evicted'
				? 'The browser was closed to make room for another chat'
				: why === 'restart'
					? 'The browser restarted'
					: 'The browser was closed';
	for (const viewer of [...session.viewers.values()]) {
		endViewer(session, viewer, {
			type: 'end',
			reason: why === 'restart' ? 'restart' : 'gone',
			message
		});
	}
	await session.context.close().catch(() => undefined);
}

/** Closes a chat's browser (browser_close, or the chat going away). */
export async function closeSession(key: string): Promise<void> {
	const session = sessions.get(key);
	if (session) await dropSession(session, 'closed');
}

/** Shutdown: closes every session, the browser connection and the proxy. */
export async function closeAllBrowserSessions(): Promise<void> {
	if (sweeper) {
		clearInterval(sweeper);
		sweeper = null;
	}
	await Promise.all([...sessions.values()].map((s) => dropSession(s, 'restart')));
	const b = browser;
	browser = null;
	if (b) await b.then((x) => x.close()).catch(() => undefined);
	const p = proxy;
	proxy = null;
	proxyUrl = null;
	if (p) await p.then((x) => x.close()).catch(() => undefined);
}

// ---------------------------------------------------------------------------
// Live preview.

export interface ViewerHandlers {
	/** A JPEG frame; call `ack` once it's passed on to get the next one. */
	onFrame: (jpeg: Buffer) => void;
	onEvent: (event: PreviewStreamEvent) => void;
}

export interface BrowserViewer {
	readonly id: string;
	ack(): void;
	close(): void;
}

function controllerFor(session: BrowserSession, viewerId: string): PreviewController {
	if (session.controller === viewerId) return 'you';
	if (session.controller) return 'another-viewer';
	return session.agentCalls > 0 ? 'agent' : 'unclaimed';
}

function sendControl(session: BrowserSession, viewer: Viewer): void {
	viewer.handlers.onEvent({
		type: 'control',
		canOperate: true,
		controller: controllerFor(session, viewer.id)
	});
}

function broadcastControl(session: BrowserSession): void {
	for (const viewer of session.viewers.values()) sendControl(session, viewer);
}

function emit(session: BrowserSession, event: PreviewStreamEvent): void {
	for (const viewer of session.viewers.values()) viewer.handlers.onEvent(event);
}

let pointerSequence = 0;

/**
 * Shows whoever watches the tab where the model is about to act, before it does.
 * Costs nothing when nobody watches, and never fails the action itself.
 */
export async function pointAt(
	session: BrowserSession,
	tab: Tab,
	target: Locator,
	phase: 'move' | 'click'
): Promise<void> {
	const watchers = () => [...session.viewers.values()].filter((v) => v.tabId === tab.id);
	if (watchers().length === 0) return;
	const timeout = CURSOR_LOCATE_TIMEOUT_MS;
	const box = await target
		.scrollIntoViewIfNeeded({ timeout })
		.then(() => target.boundingBox({ timeout }))
		.catch(() => null);
	if (!box) return;
	const x = box.x + box.width / 2;
	const y = box.y + box.height / 2;
	const show = (next: 'move' | 'click') => {
		const sequence = ++pointerSequence;
		for (const viewer of watchers()) {
			viewer.handlers.onEvent({ type: 'pointer', phase: next, x, y, sequence });
		}
	};
	show('move');
	await sleep(CURSOR_GLIDE_MS);
	if (phase !== 'click') return;
	show('click');
	await sleep(CURSOR_CLICK_LEAD_MS);
}

function endViewer(
	session: BrowserSession,
	viewer: Viewer,
	event: Extract<PreviewStreamEvent, { type: 'end' }>
): void {
	if (viewer.ended) return;
	viewer.ended = true;
	session.viewers.delete(viewer.id);
	if (session.controller === viewer.id) {
		session.controller = null;
		broadcastControl(session);
	}
	viewer.handlers.onEvent(event);
	void syncScreencast(session, viewer.tabId);
}

function deliver(viewer: Viewer, frame: Buffer): void {
	if (viewer.ended) return;
	if (viewer.inFlight) {
		viewer.pending = frame;
		return;
	}
	viewer.inFlight = true;
	viewer.handlers.onFrame(frame);
}

/**
 * Brings a tab's screencast in line with its viewers: running while anyone
 * watches, at the size of the largest. Changes for a tab run one at a time,
 * each reading the viewers as they are then, since a page has one screencast.
 */
function syncScreencast(session: BrowserSession, tabId: string): Promise<void> {
	const previous = session.screencastQueue.get(tabId) ?? Promise.resolve();
	const next = previous.then(() => reconcileScreencast(session, tabId));
	session.screencastQueue.set(tabId, next);
	void next.finally(() => {
		if (session.screencastQueue.get(tabId) === next) session.screencastQueue.delete(tabId);
	});
	return next;
}

async function reconcileScreencast(session: BrowserSession, tabId: string): Promise<void> {
	const tab = session.tabs.get(tabId);
	const watchers = [...session.viewers.values()].filter((v) => v.tabId === tabId);
	const running = session.screencasts.get(tabId);
	const wanted =
		watchers.length > 0 && tab && !session.closed
			? fitInside(
					VIEWPORT,
					watchers.reduce(
						(acc, v) => ({
							width: Math.max(acc.width, v.size.width),
							height: Math.max(acc.height, v.size.height)
						}),
						{ width: 0, height: 0 }
					)
				)
			: null;
	if (running && (!wanted || wanted.width > running.size.width)) {
		session.screencasts.delete(tabId);
		await running.stop().catch(() => undefined);
	} else if (running) {
		return;
	}
	if (!wanted || !tab) return;
	try {
		await tab.page.screencast.start({
			size: wanted,
			quality: FRAME_QUALITY,
			onFrame: ({ data, viewportWidth, viewportHeight }) => {
				for (const viewer of session.viewers.values()) {
					if (viewer.tabId !== tabId) continue;
					if (
						viewer.viewport?.width !== viewportWidth ||
						viewer.viewport?.height !== viewportHeight
					) {
						viewer.viewport = { width: viewportWidth, height: viewportHeight };
						viewer.handlers.onEvent({
							type: 'viewport',
							width: viewportWidth,
							height: viewportHeight
						});
					}
					deliver(viewer, data);
				}
			}
		});
		session.screencasts.set(tabId, { size: wanted, stop: () => tab.page.screencast.stop() });
	} catch (e) {
		log.warn('Browser screencast failed', { error: e instanceof Error ? e.message : String(e) });
	}
}

function fitInside(
	content: { width: number; height: number },
	box: { width: number; height: number }
): { width: number; height: number } {
	const scale = Math.min(box.width / content.width, box.height / content.height, 2);
	return {
		width: Math.max(Math.round(content.width * scale), 320),
		height: Math.max(Math.round(content.height * scale), 200)
	};
}

/** Attaches a viewer to one of a chat's tabs. */
export function openBrowserViewer(
	key: string,
	userId: string,
	tabId: string,
	size: { maxWidth: number; maxHeight: number },
	handlers: ViewerHandlers
): BrowserViewer {
	const session = sessions.get(key);
	if (!session || session.closed || session.userId !== userId) {
		throw new BrowserUnavailableError('The browser is not open for this chat');
	}
	if (!session.tabs.has(tabId)) throw new BrowserUnavailableError('This tab was closed');
	let count = 0;
	for (const s of sessions.values()) {
		for (const v of s.viewers.values()) if (v.userId === userId) count++;
	}
	if (count >= MAX_VIEWERS_PER_USER) {
		throw new BrowserUnavailableError('Too many browser previews are open — close one first');
	}
	const viewer: Viewer = {
		id: randomUUID(),
		userId,
		tabId,
		size: { width: size.maxWidth, height: size.maxHeight },
		handlers,
		inFlight: false,
		pending: null,
		viewport: null,
		ended: false
	};
	session.viewers.set(viewer.id, viewer);
	session.lastUsed = Date.now();
	handlers.onEvent({ type: 'ready', viewerId: viewer.id });
	sendControl(session, viewer);
	void syncScreencast(session, tabId);
	return {
		id: viewer.id,
		ack: () => {
			viewer.inFlight = false;
			session.lastUsed = Date.now();
			const next = viewer.pending;
			viewer.pending = null;
			if (next) deliver(viewer, next);
		},
		close: () => endViewer(session, viewer, { type: 'end', reason: 'error', message: 'Closed' })
	};
}

const MOUSE_BUTTONS = { left: 'left', middle: 'middle', right: 'right' } as const;

/**
 * Applies a viewer's input (already sanitized by `sanitizePreviewInput`).
 * Returns false when the viewer is gone or isn't the user's.
 */
export async function sendBrowserInput(
	key: string,
	userId: string,
	viewerId: string,
	messages: Record<string, unknown>[]
): Promise<boolean> {
	const session = sessions.get(key);
	const viewer = session?.viewers.get(viewerId);
	if (!session || !viewer || viewer.userId !== userId || session.closed) return false;
	session.lastUsed = Date.now();
	for (const m of messages) {
		try {
			// A page stuck in a script would hang input forever; drop what doesn't land.
			await within(applyInput(session, viewer, m), QUICK_TIMEOUT_MS, undefined);
		} catch (e) {
			log.warn('Browser input failed', { error: e instanceof Error ? e.message : String(e) });
		}
	}
	return true;
}

async function applyInput(
	session: BrowserSession,
	viewer: Viewer,
	m: Record<string, unknown>
): Promise<void> {
	if (m.type === 'takeControl') {
		session.controller = viewer.id;
		broadcastControl(session);
		return;
	}
	if (m.type === 'releaseControl') {
		if (session.controller === viewer.id) session.controller = null;
		broadcastControl(session);
		return;
	}
	// Everything else drives the page: only for whoever has control.
	if (session.controller !== viewer.id) return;
	const tab = session.tabs.get(viewer.tabId);
	if (!tab) return;
	const page = tab.page;
	switch (m.type) {
		case 'mouse': {
			const x = m.x as number;
			const y = m.y as number;
			await page.mouse.move(x, y);
			if (m.action === 'move') return;
			const button = MOUSE_BUTTONS[m.button as keyof typeof MOUSE_BUTTONS] ?? 'left';
			const clickCount = Math.max(1, Number(m.clickCount) || 1);
			if (m.action === 'down') await page.mouse.down({ button, clickCount });
			else await page.mouse.up({ button, clickCount });
			return;
		}
		case 'wheel':
			await page.mouse.move(m.x as number, m.y as number);
			await page.mouse.wheel(m.deltaX as number, m.deltaY as number);
			return;
		case 'key': {
			const key = playwrightKey(m);
			if (!key) return;
			// Modifier keys arrive as key events of their own, so shortcuts (Ctrl+A) work
			// by holding them like a keyboard would.
			if (m.action === 'down') await page.keyboard.down(key);
			else await page.keyboard.up(key);
			return;
		}
		case 'text':
			await page.keyboard.insertText(String(m.text));
			return;
		case 'navigate':
			await navigate(tab, checkWebUrl(String(m.url))).catch(() => undefined);
			return;
		case 'history':
			if ((m.delta as number) < 0) await goBack(tab).catch(() => undefined);
			else await page.goForward().catch(() => undefined);
			return;
		case 'reload':
			await page.reload().catch(() => undefined);
			return;
	}
}

/** Playwright names most keys like DOM `key` does; single characters type themselves. */
function playwrightKey(m: Record<string, unknown>): string | null {
	const key = typeof m.key === 'string' ? m.key : '';
	if (key === 'Unidentified' || key === 'Dead' || key === 'Process') return null;
	if (key === ' ') return 'Space';
	if (key) return key;
	return typeof m.code === 'string' && m.code ? m.code : null;
}
