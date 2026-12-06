// Firecrawl's v2 API (https://docs.firecrawl.dev): page rendering in a real browser,
// document parsing, and the team's credit balance.

import { readBodyLimited } from '../net/readBody.js';

export const FIRECRAWL_CLOUD_URL = 'https://api.firecrawl.dev';

export type FetchImpl = typeof fetch;

/** `html`: a page, rendered by Firecrawl's browser. `document`: a PDF or office file, as markdown. */
export type RenderKind = 'html' | 'document';

export interface Rendered {
	kind: RenderKind;
	/** Where the browser ended up, after redirects. */
	url: string;
	/** `html` only: the page's HTML after its scripts ran. */
	html?: string;
	/** `document` only: the document's text as markdown. */
	markdown?: string;
	title?: string;
}

export interface Credits {
	remaining: number;
	/** The plan's credits per billing period, without coupons or pay-as-you-go credits. */
	plan: number | null;
	periodEnd: string | null;
}

export class FirecrawlError extends Error {
	constructor(
		message: string,
		/** Firecrawl turned the API key down. */
		readonly rejected = false,
		/** The plan's credits are used up. */
		readonly outOfCredits = false
	) {
		super(message);
		this.name = 'FirecrawlError';
	}
}

const USER_AGENT = 'ai-chat/0.1 (+https://localhost)';
/** How long Firecrawl may take on a page; the request itself gets a little longer. */
const SCRAPE_TIMEOUT_MS = 30_000;
/** Rendered HTML can be large; Firecrawl's JSON wraps it. */
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
/** Firecrawl charges per PDF page: this caps one document's cost. */
export const MAX_DOCUMENT_PAGES = 20;
/** Firecrawl's own cache may answer for pages it rendered this recently. */
const MAX_AGE_MS = 60 * 60 * 1000;

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {});
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined);

// Local rather than shared with the search providers: those import fetch's helpers, which import this.
async function readJson(res: Response, maxBytes: number): Promise<unknown> {
	const { body, truncated } = await readBodyLimited(res, maxBytes);
	if (truncated) throw new Error('response too large');
	return JSON.parse(body.toString('utf-8'));
}

function networkMessage(e: unknown): string {
	if (e instanceof Error && e.name === 'TimeoutError') return 'timed out';
	const cause = (e as { cause?: unknown })?.cause;
	const reason =
		cause instanceof Error ? cause.message : e instanceof Error ? e.message : String(e);
	return reason || 'request failed';
}

const headers = (apiKey: string | null) => ({
	accept: 'application/json',
	'content-type': 'application/json',
	'user-agent': USER_AGENT,
	...(apiKey ? { authorization: `Bearer ${apiKey}` } : {})
});

const endpoint = (baseUrl: string, path: string) => `${baseUrl.replace(/\/+$/, '')}/v2/${path}`;

function withTimeout(signal: AbortSignal | undefined, ms: number): AbortSignal {
	const timeout = AbortSignal.timeout(ms);
	return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

async function errorFor(res: Response): Promise<FirecrawlError> {
	let detail = '';
	try {
		detail = str(obj(await readJson(res, 64 * 1024)).error) ?? '';
	} catch {
		// No JSON body: the status says enough.
	}
	if (res.status === 401 || res.status === 403) {
		return new FirecrawlError('Firecrawl rejected the API key', true);
	}
	if (res.status === 402) {
		return new FirecrawlError('Firecrawl credits are used up', false, true);
	}
	if (res.status === 429) return new FirecrawlError('Firecrawl rate limit reached');
	if (res.status === 408) return new FirecrawlError('Firecrawl timed out loading the page');
	return new FirecrawlError(
		`Firecrawl request failed (${res.status}${detail ? `: ${detail}` : ''})`
	);
}

async function request(
	url: string,
	init: RequestInit,
	signal: AbortSignal | undefined,
	fetchImpl: FetchImpl
): Promise<Json> {
	let res: Response;
	try {
		res = await fetchImpl(url, init);
	} catch (e) {
		// A cancelled call isn't Firecrawl's failure.
		if (signal?.aborted) throw signal.reason;
		throw new FirecrawlError(`Firecrawl is unreachable (${networkMessage(e)})`);
	}
	if (!res.ok) throw await errorFor(res);
	try {
		return obj(await readJson(res, MAX_RESPONSE_BYTES));
	} catch {
		throw new FirecrawlError('Firecrawl returned an unexpected response');
	}
}

/**
 * Renders one URL: a page's HTML after its scripts ran (so `fetch` can convert it like
 * any other page, structured data included), or a document as markdown.
 */
export async function scrape(
	baseUrl: string,
	apiKey: string | null,
	url: string,
	kind: RenderKind,
	opts: { signal?: AbortSignal } = {},
	fetchImpl: FetchImpl = fetch
): Promise<Rendered> {
	const body: Json = {
		url,
		formats: [kind === 'html' ? 'rawHtml' : 'markdown'],
		timeout: SCRAPE_TIMEOUT_MS,
		maxAge: MAX_AGE_MS,
		blockAds: true,
		proxy: 'auto',
		parsers: [{ type: 'pdf', maxPages: MAX_DOCUMENT_PAGES }]
	};
	const data = obj(
		(
			await request(
				endpoint(baseUrl, 'scrape'),
				{
					method: 'POST',
					headers: headers(apiKey),
					body: JSON.stringify(body),
					signal: withTimeout(opts.signal, SCRAPE_TIMEOUT_MS + 15_000)
				},
				opts.signal,
				fetchImpl
			)
		).data
	);
	const meta = obj(data.metadata);
	const status = typeof meta.statusCode === 'number' ? meta.statusCode : null;
	if (status !== null && status >= 400) {
		throw new FirecrawlError(`the page answered ${status} in Firecrawl's browser too`);
	}
	const content = kind === 'html' ? str(data.rawHtml) : str(data.markdown);
	if (!content) {
		throw new FirecrawlError(str(meta.error) ?? 'Firecrawl returned no content for the page');
	}
	return {
		kind,
		url: str(meta.url) ?? str(meta.sourceURL) ?? url,
		...(kind === 'html' ? { html: content } : { markdown: content }),
		...(str(meta.title) ? { title: str(meta.title) } : {})
	};
}

/** The team's credit balance; also how a key is checked, since it costs nothing. */
export async function creditUsage(
	baseUrl: string,
	apiKey: string,
	opts: { signal?: AbortSignal } = {},
	fetchImpl: FetchImpl = fetch
): Promise<Credits> {
	const data = obj(
		(
			await request(
				endpoint(baseUrl, 'team/credit-usage'),
				{ headers: headers(apiKey), signal: withTimeout(opts.signal, 10_000) },
				opts.signal,
				fetchImpl
			)
		).data
	);
	const remaining = data.remainingCredits;
	if (typeof remaining !== 'number') {
		throw new FirecrawlError('Firecrawl returned an unexpected response');
	}
	return {
		remaining,
		plan: typeof data.planCredits === 'number' ? data.planCredits : null,
		periodEnd: str(data.billingPeriodEnd) ?? null
	};
}
