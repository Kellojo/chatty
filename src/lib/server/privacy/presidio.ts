/**
 * Microsoft Presidio, an optional self-hosted PII detector, next to the
 * Decisions model in the privacy check. It finds structured identifiers
 * (e-mail, phone, IBAN, card and ID numbers) with patterns and checksums,
 * which a small decision model gets wrong both ways. Its hits only ever add
 * labels; topics such as health stay with the Decisions model.
 *
 * The admin sets its URL (PRESIDIO_URL or Settings → Services), so it may be on
 * localhost or a private network, like SearXNG. The text checked is sent to it:
 * it must be the admin's own instance.
 */
import { config } from '../config.js';
import type { Db } from '../db/index.js';
import { deleteSetting, getSetting, setSetting } from '../db/repo/settings.js';
import { createLogger } from '../logger.js';
import { readBodyLimited } from '../net/readBody.js';
import { linkLocalGuardedAgent } from '../net/safeFetch.js';

const log = createLogger('privacy');

const URL_SETTING = 'privacy.presidio.url';

export type FetchImpl = typeof fetch;

export interface PresidioInfo {
	source: 'env' | 'app' | null;
	url: string | null;
	/** Languages the instance analyzes; null when it isn't set up or doesn't answer. */
	languages: string[] | null;
}

/**
 * The entities the check asks for, and the label each one counts as. The labels
 * are the classify questions' labels, so a profile only keeps the ones it asks
 * about. Names, places, dates and URLs are left out: in chats they are mostly
 * public figures, cities and ordinary dates.
 */
export const ENTITY_LABELS: Readonly<Record<string, readonly string[]>> = Object.freeze({
	EMAIL_ADDRESS: ['contact details'],
	PHONE_NUMBER: ['contact details'],
	IBAN_CODE: ['money', 'contact details'],
	CREDIT_CARD: ['money'],
	US_BANK_NUMBER: ['money', 'contact details'],
	US_SSN: ['contact details'],
	US_ITIN: ['contact details', 'money'],
	US_PASSPORT: ['contact details'],
	US_DRIVER_LICENSE: ['contact details'],
	UK_NHS: ['contact details', 'health'],
	DE_TAX_ID: ['contact details', 'money'],
	DE_TAX_NUMBER: ['money'],
	DE_PASSPORT: ['contact details'],
	DE_ID_CARD: ['contact details'],
	DE_SOCIAL_SECURITY: ['contact details'],
	DE_HEALTH_INSURANCE: ['contact details', 'health'],
	DE_FUEHRERSCHEIN: ['contact details']
});

/** Below this, Presidio's pattern hits are guesses (its phone numbers score 0.4). */
const SCORE_THRESHOLD = 0.4;
/** Characters per /analyze call; spaCy's NER slows down sharply on huge texts. */
const CHUNK = 50_000;
const ANALYZE_TIMEOUT_MS = 5_000;
const VERIFY_TIMEOUT_MS = 10_000;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
/** After a failed probe, the instance isn't asked again for this long. */
const RETRY_AFTER_MS = 60_000;

// ── Configuration ────────────────────────────────────────────────────────────

/** The admin's base URL: http(s) only, no query or fragment, a pasted endpoint cut back. */
export function normalizePresidioUrl(raw: string): string {
	let u: URL;
	try {
		u = new URL(raw.trim());
	} catch {
		throw new Error('Enter a full URL, like http://presidio:3000');
	}
	if (u.protocol !== 'http:' && u.protocol !== 'https:') {
		throw new Error('The URL must start with http:// or https://');
	}
	u.search = '';
	u.hash = '';
	const path = u.pathname.replace(/\/+$/, '').replace(/\/(analyze|health)$/, '');
	return `${u.origin}${path}`;
}

function envUrl(): string | null {
	if (!config.PRESIDIO_URL) return null;
	try {
		return normalizePresidioUrl(config.PRESIDIO_URL);
	} catch {
		return config.PRESIDIO_URL.replace(/\/+$/, '');
	}
}

/** The env var wins, so Docker setups can pin it; otherwise the URL saved in the app. */
export function getPresidioUrl(db: Db): string | null {
	return envUrl() ?? getSetting<string>(db, URL_SETTING) ?? null;
}

export function getPresidioInfo(db: Db): PresidioInfo {
	const url = getPresidioUrl(db);
	return {
		source: envUrl() ? 'env' : getSetting<string>(db, URL_SETTING) ? 'app' : null,
		url,
		languages: url && probed?.url === url ? Object.keys(probed.entities) : null
	};
}

/** The info after probing the instance (once, then cached), so its languages are known. */
export async function loadPresidioInfo(
	db: Db,
	fetchImpl: FetchImpl = fetch
): Promise<PresidioInfo> {
	const url = getPresidioUrl(db);
	if (url) await supported(url, fetchImpl);
	return getPresidioInfo(db);
}

/** Saves the URL after the instance answers; a failing one throws and changes nothing. */
export async function savePresidioUrl(
	db: Db,
	raw: string,
	fetchImpl: FetchImpl = fetch
): Promise<string> {
	const url = normalizePresidioUrl(raw);
	const entities = await probe(url, fetchImpl);
	setSetting(db, URL_SETTING, url);
	probed = { url, entities };
	failedProbe = null;
	return url;
}

export function clearPresidioUrl(db: Db): void {
	deleteSetting(db, URL_SETTING);
	probed = null;
}

// ── Talking to the instance ──────────────────────────────────────────────────

/** What the instance supports, per language: the entities of ENTITY_LABELS it detects. */
type Supported = Record<string, string[]>;

/** The last successful probe; reset on save and clear. */
let probed: { url: string; entities: Supported } | null = null;
let failedProbe: { url: string; at: number } | null = null;

/** For tests: forget what was probed. */
export function resetPresidioCache(): void {
	probed = null;
	failedProbe = null;
}

async function call(
	url: string,
	init: RequestInit,
	timeoutMs: number,
	fetchImpl: FetchImpl
): Promise<unknown> {
	let res: Response;
	try {
		res = await fetchImpl(url, {
			...init,
			signal: AbortSignal.timeout(timeoutMs),
			dispatcher: linkLocalGuardedAgent
		} as RequestInit);
	} catch (e) {
		const timedOut = e instanceof Error && e.name === 'TimeoutError';
		throw new Error(`Presidio is unreachable (${timedOut ? 'timed out' : 'request failed'})`, {
			cause: e
		});
	}
	const { body } = await readBodyLimited(res, MAX_BODY_BYTES);
	const text = body.toString('utf-8');
	if (!res.ok) {
		let reason = '';
		try {
			reason = String((JSON.parse(text) as { error?: unknown }).error ?? '');
		} catch {
			/* not JSON */
		}
		throw new Error(`Presidio returned HTTP ${res.status}${reason ? `: ${reason}` : ''}`);
	}
	try {
		return JSON.parse(text);
	} catch {
		throw new Error('Presidio answered with something other than JSON; check the URL');
	}
}

/** One /analyze call; throws on anything but a result list. */
async function analyze(
	url: string,
	body: { text: string; language: string; entities: string[] },
	timeoutMs: number,
	fetchImpl: FetchImpl
): Promise<AnalyzerResult[]> {
	const results = await call(
		`${url}/analyze`,
		{
			method: 'POST',
			headers: { 'content-type': 'application/json', accept: 'application/json' },
			body: JSON.stringify({ ...body, score_threshold: SCORE_THRESHOLD })
		},
		timeoutMs,
		fetchImpl
	);
	if (!Array.isArray(results)) throw new Error('Presidio returned an unexpected result');
	return results as AnalyzerResult[];
}

/**
 * Asks the instance which entities it detects, for English and German, and runs
 * a test analysis in each. English must work (the stock image is English only);
 * German counts when the image was built with a German model.
 */
async function probe(url: string, fetchImpl: FetchImpl): Promise<Supported> {
	const entities: Supported = {};
	for (const language of ['en', 'de']) {
		try {
			const list = await call(
				`${url}/supportedentities?language=${language}`,
				{ headers: { accept: 'application/json' } },
				VERIFY_TIMEOUT_MS,
				fetchImpl
			);
			if (!Array.isArray(list)) throw new Error('Presidio returned an unexpected entity list');
			const wanted = list.filter((e): e is string => typeof e === 'string' && e in ENTITY_LABELS);
			if (wanted.length === 0) continue;
			// The entity list isn't tied to an installed language model; analyzing is.
			await analyze(
				url,
				{ text: 'Chatty', language, entities: wanted },
				VERIFY_TIMEOUT_MS,
				fetchImpl
			);
			entities[language] = wanted;
		} catch (e) {
			if (language === 'en') throw e;
			// No German model in this image.
		}
	}
	if (!entities.en && !entities.de) {
		throw new Error('Presidio detects none of the identifiers the check needs');
	}
	return entities;
}

/** The probed entities for `url`, probing once (and not again for a while after a failure). */
async function supported(url: string, fetchImpl: FetchImpl): Promise<Supported | null> {
	if (probed?.url === url) return probed.entities;
	if (failedProbe?.url === url && Date.now() - failedProbe.at < RETRY_AFTER_MS) return null;
	try {
		const entities = await probe(url, fetchImpl);
		probed = { url, entities };
		failedProbe = null;
		return entities;
	} catch (e) {
		failedProbe = { url, at: Date.now() };
		log.warn('Presidio is not available', { error: e instanceof Error ? e.message : String(e) });
		return null;
	}
}

interface AnalyzerResult {
	entity_type?: unknown;
	start?: unknown;
	end?: unknown;
	score?: unknown;
}

// ── Example data ─────────────────────────────────────────────────────────────

const EXAMPLE_EMAIL =
	/@(?:[\w-]+\.)*(?:example\.(?:com|org|net)|[\w-]+\.(?:example|test|invalid|localhost))$|@localhost$/i;
/** Fictional numbers: the 555-0100…0199 range and its variants. */
const EXAMPLE_PHONE = /555[\s.-]?01\d\d/;
/** Payment providers' documented test cards. */
const TEST_CARDS = new Set([
	'4111111111111111',
	'4242424242424242',
	'4000056655665556',
	'5555555555554444',
	'5105105105105100',
	'2223003122003222',
	'378282246310005',
	'371449635398431',
	'6011111111111117',
	'3566002020360505'
]);

/** Whether a hit is documentation or test data rather than a real person's. */
export function isExampleValue(entity: string, value: string): boolean {
	if (entity === 'EMAIL_ADDRESS') return EXAMPLE_EMAIL.test(value.trim());
	if (entity === 'PHONE_NUMBER') return EXAMPLE_PHONE.test(value);
	if (entity === 'CREDIT_CARD') return TEST_CARDS.has(value.replace(/\D/g, ''));
	return false;
}

/**
 * The labels Presidio's hits in `text` count as, [] when it found none, or null
 * when it isn't set up or didn't answer. Never throws: a failure leaves the
 * check to the Decisions model.
 */
export async function detectWithPresidio(
	db: Db,
	text: string,
	fetchImpl: FetchImpl = fetch
): Promise<string[] | null> {
	const url = getPresidioUrl(db);
	if (!url || !text.trim()) return null;
	const languages = await supported(url, fetchImpl);
	if (!languages) return null;
	const labels = new Set<string>();
	try {
		for (const [language, entities] of Object.entries(languages)) {
			for (let at = 0; at < text.length; at += CHUNK) {
				const chunk = text.slice(at, at + CHUNK);
				const results = await analyze(
					url,
					{ text: chunk, language, entities },
					ANALYZE_TIMEOUT_MS,
					fetchImpl
				);
				for (const r of results) {
					const entity = typeof r.entity_type === 'string' ? r.entity_type : '';
					const mapped = ENTITY_LABELS[entity];
					if (!mapped || typeof r.score !== 'number' || r.score < SCORE_THRESHOLD) continue;
					const value =
						typeof r.start === 'number' && typeof r.end === 'number'
							? chunk.slice(r.start, r.end)
							: '';
					if (isExampleValue(entity, value)) continue;
					for (const label of mapped) labels.add(label);
				}
			}
		}
	} catch (e) {
		// The next check probes again: the instance may have been restarted with other models.
		probed = null;
		log.warn('Presidio check failed', { error: e instanceof Error ? e.message : String(e) });
		return null;
	}
	return [...labels];
}
