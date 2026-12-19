// Shapes what the browser tools hand the model. Page snapshots are Playwright's
// "ai" aria snapshots (YAML with `[ref=e12]` element references); a full one can
// run to tens of thousands of tokens, which local models can't afford per step.

/** A full snapshot, from browser_open and browser_snapshot. */
export const SNAPSHOT_MAX_CHARS = 12_000;
/** The page after an action: enough to see what changed near the top. */
export const ACTION_SNAPSHOT_MAX_CHARS = 3_000;
const MAX_FIND_MATCHES = 30;

/**
 * Cuts a snapshot at a line boundary and says how to see the rest, so the model
 * knows it's partial instead of acting on half a page.
 */
export function trimSnapshot(snapshot: string, maxChars: number): string {
	if (snapshot.length <= maxChars) return snapshot;
	const cut = snapshot.lastIndexOf('\n', maxChars);
	const kept = snapshot.slice(0, cut > 0 ? cut : maxChars);
	const omitted = snapshot.slice(kept.length).split('\n').filter(Boolean).length;
	return (
		`${kept}\n[… ${omitted} more lines. Use browser_find to look for something specific, ` +
		`or browser_snapshot with a ref to expand one part.]`
	);
}

// Pages that only a person may get past: Cloudflare's verification, CAPTCHAs,
// "press and hold" checks. Matched on the page header (title) and snapshot text.
const BOT_CHECK = [
	/Page: Just a moment\.\.\./i,
	/Attention Required! \| Cloudflare/i,
	/Performing security verification/i,
	/Verify(ing)? you are (a )?human/i,
	/Checking (if the site connection is secure|your browser)/i,
	/challenges\.cloudflare\.com/i,
	/Cloudflare security challenge/i,
	/I'm not a robot/i,
	/\b(re|h)captcha\b/i,
	/Press (&|and) Hold/i
];

/** True when the page is a bot check (Cloudflare verification, CAPTCHA). */
export function isBotCheck(page: string): boolean {
	return BOT_CHECK.some((re) => re.test(page));
}

/**
 * Added to the page when it's a bot check. Getting past one is the user's job:
 * the model shouldn't try, and waiting doesn't help a headless browser.
 */
export const BOT_CHECK_NOTE =
	'[This page is a bot check (CAPTCHA or security verification). Do not try to solve or get ' +
	'around it, and do not keep waiting for it. End your turn and ask the user to press "Take ' +
	'control" in the browser preview, complete the check there (and log in, if needed), then ' +
	'hand control back and tell you to continue.]';

export const MASK = '••••••••';

/**
 * Hides secret field values in a snapshot. Playwright's aria snapshot prints
 * every textbox's value, password fields included, so whatever the user typed
 * into a login form via the preview would otherwise reach the model. `secrets`
 * are the values of the page's password-type fields: a textbox showing one is
 * masked, and longer ones are masked wherever else they appear (echoed text).
 */
export function redactSecrets(snapshot: string, secrets: readonly string[]): string {
	const values = new Set(secrets.filter((s) => s.length > 0));
	if (values.size === 0) return snapshot;
	const echoed = [...values].filter((s) => s.length >= 4).sort((a, b) => b.length - a.length);
	return snapshot
		.split('\n')
		.map((line) => {
			const field = /^(\s*- textbox\b.*?): (.*)$/.exec(line);
			if (field && values.has(field[2])) return `${field[1]}: ${MASK}`;
			let out = line;
			for (const secret of echoed) out = out.split(secret).join(MASK);
			return out;
		})
		.join('\n');
}

/**
 * Lines of the snapshot that mention `query` (case-insensitive), each with the
 * nearest ancestor that has a ref, so a matching text can be clicked via its
 * container. Far cheaper than reading the whole page.
 */
export function findInSnapshot(snapshot: string, query: string): string {
	const needle = query.trim().toLowerCase();
	if (!needle) return 'Nothing to look for.';
	const lines = snapshot.split('\n');
	const matches: string[] = [];
	let total = 0;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		if (!line.toLowerCase().includes(needle)) continue;
		total++;
		if (matches.length >= MAX_FIND_MATCHES) continue;
		let entry = line.trim();
		if (!/\[ref=[^\]]+\]/.test(line)) {
			const parent = refAncestor(lines, i);
			if (parent) entry += `   (inside: ${parent})`;
		}
		matches.push(entry);
	}
	if (total === 0) return `No element on the page mentions "${query}".`;
	const more = total > matches.length ? `\n[… ${total - matches.length} more matches]` : '';
	return `${total} match${total === 1 ? '' : 'es'} for "${query}":\n${matches.join('\n')}${more}`;
}

function indent(line: string): number {
	return line.length - line.trimStart().length;
}

function refAncestor(lines: string[], index: number): string | null {
	let depth = indent(lines[index]);
	for (let i = index - 1; i >= 0; i--) {
		const d = indent(lines[i]);
		if (d >= depth) continue;
		depth = d;
		if (/\[ref=[^\]]+\]/.test(lines[i])) return lines[i].trim().slice(0, 160);
	}
	return null;
}

const NET_ERRORS: Record<string, string> = {
	ERR_TUNNEL_CONNECTION_FAILED:
		'blocked: the browser may only open public web addresses on the usual ports',
	ERR_PROXY_CONNECTION_FAILED: 'the browser could not reach its network proxy',
	ERR_NAME_NOT_RESOLVED: 'the domain does not exist',
	ERR_CONNECTION_REFUSED: 'the site refused the connection',
	ERR_CONNECTION_TIMED_OUT: 'the site did not answer',
	ERR_CERT_AUTHORITY_INVALID: "the site's certificate is not trusted",
	ERR_ABORTED: 'the navigation was interrupted (often a download, or another navigation)'
};

/** A Playwright error as one line the model can act on. */
export function describeBrowserError(e: unknown): string {
	const raw = e instanceof Error ? e.message : String(e);
	const net = /net::(ERR_[A-Z_]+)/.exec(raw);
	if (net) return NET_ERRORS[net[1]] ?? `the page failed to load (${net[1]})`;
	if (/Timeout \d+ms exceeded/i.test(raw)) {
		return 'timed out. The element may be hidden, covered or not on the page any more: take a new snapshot';
	}
	if (/aria-ref|getByRef|ref .* not found|No element matches/i.test(raw)) {
		return 'that ref is not on the page any more: take a new snapshot and use a ref from it';
	}
	if (/Target (page, context or browser )?(has been )?closed/i.test(raw)) {
		return 'the browser was closed; open the page again';
	}
	// Playwright messages carry a call log after the first line.
	return raw.split('\n')[0].slice(0, 300);
}

/** Only web pages: file:, data:, javascript: and the like never reach the egress proxy. */
export function checkWebUrl(raw: string): string {
	let url: URL;
	try {
		url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
	} catch {
		throw new Error(`not a valid URL: ${raw}`);
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') {
		throw new Error(`only http and https pages can be opened, not ${url.protocol}`);
	}
	if (url.username || url.password) throw new Error('URLs with credentials are not allowed');
	return url.href;
}
