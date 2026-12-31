/**
 * A read-only client for the Paperless-ngx REST API. It only ever sends GET requests, to
 * the address the user connected: redirects are refused, so the token goes nowhere else.
 * LAN addresses are allowed, loopback and link-local ones are not (see lanFetch).
 */
import { BlockedAddressError, lanFetch } from '../net/safeFetch.js';
import { readBodyLimited } from '../net/readBody.js';

const TIMEOUT_MS = 30_000;
/** A document's text can be long, but never this long. */
const MAX_BODY_BYTES = 20 * 1024 * 1024;
/** A document's file: scans with many pages get large. */
const MAX_FILE_BYTES = 100 * 1024 * 1024;
const MAX_EXCERPT_CHARS = 300;
/** Tags, correspondents and types per request. */
const NAMES_PAGE_SIZE = 100;

export interface PaperlessConnection {
	baseUrl: string;
	token: string;
}

/** Something the user or model can act on; its message never holds the token. */
export class PaperlessError extends Error {
	constructor(
		message: string,
		readonly status: number | null = null
	) {
		super(message);
		this.name = 'PaperlessError';
	}
}

export const LABEL_KINDS = ['tags', 'correspondents', 'document_types'] as const;
export type LabelKind = (typeof LABEL_KINDS)[number];

export interface DocumentQuery {
	query?: string;
	correspondent?: string;
	documentType?: string;
	tag?: string;
	/** Document dates, YYYY-MM-DD, both inclusive. */
	from?: string;
	to?: string;
	sort?: 'newest' | 'oldest';
	page: number;
	pageSize: number;
}

export interface PaperlessDocument {
	id: number;
	title: string;
	/** The date on the document. */
	date: string | null;
	correspondent?: string;
	type?: string;
	tags?: string[];
	/** Opens the document in Paperless. */
	url: string;
}

interface ApiDocument {
	id: number;
	title?: string;
	created?: string | null;
	correspondent?: number | null;
	document_type?: number | null;
	tags?: number[];
	content?: string | null;
	original_file_name?: string | null;
	/** Null when Paperless made no PDF of the original. */
	archived_file_name?: string | null;
	notes?: { note?: string }[];
	__search_hit__?: { highlights?: string | null };
}

interface ApiPage<T> {
	count: number;
	next: string | null;
	results: T[];
}

/** The address as stored (no trailing slash), or null when it can't be a Paperless address. */
export function normalizeBaseUrl(input: string): string | null {
	let url: URL;
	try {
		url = new URL(input.trim());
	} catch {
		return null;
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
	if (url.username || url.password) return null;
	// What people copy from the browser: Paperless opens at /dashboard.
	const path = url.pathname.replace(/\/+$/, '').replace(/\/dashboard$/, '');
	return url.origin + path;
}

async function request(
	{ baseUrl, token }: PaperlessConnection,
	path: string,
	{
		params = {},
		accept,
		maxBytes
	}: {
		params?: Record<string, string | number | undefined>;
		accept: string;
		maxBytes: number;
	}
): Promise<{ res: Response; body: Buffer }> {
	const url = new URL(`${baseUrl}/api/${path}/`);
	for (const [key, value] of Object.entries(params)) {
		if (value !== undefined) url.searchParams.set(key, String(value));
	}
	let res: Response;
	let body: { body: Buffer; truncated: boolean };
	try {
		res = await lanFetch(url.href, {
			headers: { authorization: `Token ${token}`, accept },
			redirect: 'manual',
			signal: AbortSignal.timeout(TIMEOUT_MS)
		});
		body = await readBodyLimited(res, maxBytes);
	} catch (e) {
		if (e instanceof BlockedAddressError) {
			throw new PaperlessError('Chatty doesn’t connect to localhost or reserved addresses');
		}
		if (e instanceof Error && e.name === 'TimeoutError') {
			throw new PaperlessError('Paperless took too long to answer');
		}
		throw new PaperlessError('Couldn’t reach Paperless at this address');
	}
	if (res.status >= 300 && res.status < 400) {
		throw new PaperlessError(
			'This address redirects somewhere else. Use the final address, and check that no other login page sits in front of Paperless',
			res.status
		);
	}
	if (res.status === 401) throw new PaperlessError('Paperless didn’t accept the token', 401);
	if (res.status === 403) {
		throw new PaperlessError('The Paperless user isn’t allowed to view this', 403);
	}
	if (!res.ok) {
		throw new PaperlessError(`Paperless answered with an error (${res.status})`, res.status);
	}
	if (body.truncated) throw new PaperlessError('The answer from Paperless is too large');
	return { res, body: body.body };
}

async function get<T>(
	connection: PaperlessConnection,
	path: string,
	params: Record<string, string | number | undefined> = {}
): Promise<T> {
	const { res, body } = await request(connection, path, {
		params,
		accept: 'application/json',
		maxBytes: MAX_BODY_BYTES
	});
	try {
		return JSON.parse(body.toString('utf8')) as T;
	} catch {
		throw new PaperlessError('This address didn’t answer like Paperless', res.status);
	}
}

/** Checks the address and token by asking for one document. */
export async function checkConnection(connection: PaperlessConnection): Promise<void> {
	const page = await get<Partial<ApiPage<unknown>> | null>(connection, 'documents', {
		page_size: 1
	});
	if (typeof page?.count !== 'number' || !Array.isArray(page.results)) {
		throw new PaperlessError('This address didn’t answer like Paperless');
	}
}

/** Names for the ids the documents use. A kind the user may not view is left out. */
async function labelNames(connection: PaperlessConnection, docs: ApiDocument[]) {
	const lookup = async (kind: LabelKind, ids: (number | null | undefined)[]) => {
		const unique = [...new Set(ids.filter((id) => id != null))];
		const names = new Map<number, string>();
		for (let i = 0; i < unique.length; i += NAMES_PAGE_SIZE) {
			try {
				const page = await get<ApiPage<{ id: number; name: string }>>(connection, kind, {
					id__in: unique.slice(i, i + NAMES_PAGE_SIZE).join(','),
					page_size: NAMES_PAGE_SIZE
				});
				for (const item of page.results) names.set(item.id, item.name);
			} catch (e) {
				if (!(e instanceof PaperlessError && e.status === 403)) throw e;
			}
		}
		return names;
	};
	const [correspondents, types, tags] = await Promise.all([
		lookup(
			'correspondents',
			docs.map((d) => d.correspondent)
		),
		lookup(
			'document_types',
			docs.map((d) => d.document_type)
		),
		lookup(
			'tags',
			docs.flatMap((d) => d.tags ?? [])
		)
	]);
	return { correspondents, types, tags };
}

type Names = Awaited<ReturnType<typeof labelNames>>;

function toDocument(baseUrl: string, doc: ApiDocument, names: Names): PaperlessDocument {
	const correspondent = names.correspondents.get(doc.correspondent ?? -1);
	const type = names.types.get(doc.document_type ?? -1);
	const tags = (doc.tags ?? []).flatMap((id) => names.tags.get(id) ?? []);
	return {
		id: doc.id,
		title: doc.title ?? '',
		date: doc.created?.slice(0, 10) ?? null,
		...(correspondent ? { correspondent } : {}),
		...(type ? { type } : {}),
		...(tags.length ? { tags } : {}),
		url: `${baseUrl}/documents/${doc.id}`
	};
}

export async function searchDocuments(
	connection: PaperlessConnection,
	q: DocumentQuery
): Promise<{
	total: number;
	more: boolean;
	documents: (PaperlessDocument & { excerpt?: string })[];
}> {
	const query = q.query?.trim() || undefined;
	// A text search ranks by relevance unless told otherwise.
	const sort = q.sort ?? (query ? undefined : 'newest');
	let page: ApiPage<ApiDocument>;
	try {
		page = await get<ApiPage<ApiDocument>>(connection, 'documents', {
			query,
			correspondent__name__icontains: q.correspondent,
			document_type__name__icontains: q.documentType,
			tags__name__icontains: q.tag,
			created__gte: q.from,
			created__lte: q.to,
			ordering: sort && (sort === 'newest' ? '-created' : 'created'),
			page: q.page,
			page_size: q.pageSize
		});
	} catch (e) {
		if (e instanceof PaperlessError && e.status === 400) {
			throw new PaperlessError('Paperless didn’t understand the search. Try plain words', 400);
		}
		// Paperless answers a page past the last one with 404.
		if (e instanceof PaperlessError && e.status === 404 && q.page > 1) {
			throw new PaperlessError('There are no more results', 404);
		}
		throw e;
	}
	const names = await labelNames(connection, page.results);
	return {
		total: page.count,
		more: page.next !== null,
		documents: page.results.map((doc) => {
			const excerpt = doc.__search_hit__?.highlights
				?.replace(/<[^>]*>/g, '')
				.replace(/\s+/g, ' ')
				.trim()
				.slice(0, MAX_EXCERPT_CHARS);
			return {
				...toDocument(connection.baseUrl, doc, names),
				...(excerpt ? { excerpt } : {})
			};
		})
	};
}

async function getDocument(connection: PaperlessConnection, id: number): Promise<ApiDocument> {
	try {
		return await get<ApiDocument>(connection, `documents/${id}`);
	} catch (e) {
		if (e instanceof PaperlessError && e.status === 404) {
			throw new PaperlessError(`There is no document ${id}`, 404);
		}
		throw e;
	}
}

/** One document with its recognised text and notes. */
export async function readDocument(
	connection: PaperlessConnection,
	id: number
): Promise<PaperlessDocument & { content: string; notes: string[] }> {
	const doc = await getDocument(connection, id);
	const names = await labelNames(connection, [doc]);
	return {
		...toDocument(connection.baseUrl, doc, names),
		content: doc.content ?? '',
		notes: (doc.notes ?? []).flatMap((n) => n.note || [])
	};
}

/** The file name in a Content-Disposition header; the UTF-8 form wins over the plain one. */
function dispositionName(header: string | null): string | null {
	const encoded = header?.match(/filename\*=utf-8''([^;]+)/i)?.[1];
	if (encoded) {
		try {
			return decodeURIComponent(encoded.trim());
		} catch {
			// Not valid percent-encoding: the plain name may be.
		}
	}
	return header?.match(/filename="([^"]+)"/i)?.[1] ?? null;
}

/** A document's file as Paperless shows it: the archived PDF, or the original without one. */
export async function downloadDocument(
	connection: PaperlessConnection,
	id: number
): Promise<{ name: string; type: string | null; body: Buffer }> {
	try {
		// Not `application/pdf`: Paperless refuses types its API doesn't list.
		const { res, body } = await request(connection, `documents/${id}/download`, {
			accept: '*/*',
			maxBytes: MAX_FILE_BYTES
		});
		const name = dispositionName(res.headers.get('content-disposition'));
		return {
			name: name ?? `document-${id}.pdf`,
			type: res.headers.get('content-type'),
			body
		};
	} catch (e) {
		if (e instanceof PaperlessError && e.status === 404) {
			throw new PaperlessError(`There is no document ${id}`, 404);
		}
		throw e;
	}
}

/** Paperless's own picture of a document's first page. */
export async function documentThumbnail(
	connection: PaperlessConnection,
	id: number
): Promise<{ type: string | null; body: Buffer }> {
	const { res, body } = await request(connection, `documents/${id}/thumb`, {
		accept: '*/*',
		maxBytes: MAX_BODY_BYTES
	});
	return { type: res.headers.get('content-type'), body };
}

/** The name `downloadDocument` gives the file, without loading it. */
export async function documentFileName(
	connection: PaperlessConnection,
	id: number
): Promise<string> {
	const doc = await getDocument(connection, id);
	return doc.archived_file_name || doc.original_file_name || `${doc.title || `document-${id}`}.pdf`;
}

/** The tags, correspondents or document types whose name contains `name`. */
export async function listLabels(
	connection: PaperlessConnection,
	kind: LabelKind,
	name?: string
): Promise<{ total: number; items: { name: string; documents?: number }[] }> {
	const page = await get<ApiPage<{ name: string; document_count?: number }>>(connection, kind, {
		name__icontains: name,
		page_size: NAMES_PAGE_SIZE
	});
	return {
		total: page.count,
		items: page.results.map((item) => ({ name: item.name, documents: item.document_count }))
	};
}
