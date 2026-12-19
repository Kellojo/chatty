import { z } from 'zod';

const boolFromString = (fallback: 'true' | 'false') =>
	z
		.enum(['true', 'false'])
		.default(fallback)
		.transform((v) => v === 'true');

function isValidTimeZone(timeZone: string): boolean {
	try {
		new Intl.DateTimeFormat('en-US', { timeZone });
		return true;
	} catch {
		return false;
	}
}

const schema = z.object({
	DATABASE_PATH: z.string().default('./data/ai-chat.db'),
	MEMORY_VOLUME: z.string().default('./memory'),
	SKILLS_VOLUME: z.string().default('./skills'),
	DOCUMENTS_VOLUME: z.string().default('./documents'),
	WORKSPACES_VOLUME: z.string().default('./workspaces'),
	WORKSPACE_GC_DAYS: z.coerce.number().int().min(1).default(30),
	TZ: z
		.string()
		.default('UTC')
		.refine(isValidTimeZone, { message: 'must be a valid IANA time zone (e.g. Europe/Berlin)' }),
	ENABLE_SIGNUP: boolFromString('true'),
	ENABLE_PASSWORD_LOGIN: boolFromString('true'),
	OIDC_ONLY: boolFromString('false'),
	OIDC_ISSUER: z.string().url().optional(),
	OIDC_CLIENT_ID: z.string().optional(),
	OIDC_CLIENT_SECRET: z.string().optional(),
	OIDC_SCOPES: z.string().default('openid profile email'),
	AUTO_PROMOTE_FIRST_USER: boolFromString('true'),
	AGENT_MAX_STEPS: z.coerce.number().int().min(1).default(25),
	CHAT_COMPACT_TOKENS: z.coerce.number().int().min(0).default(60000),
	CHAT_COMPACT_KEEP_MESSAGES: z.coerce.number().int().min(2).default(20),
	MAX_ATTACHMENT_SIZE_MB: z.coerce.number().int().min(1).default(50),
	// Chats untouched for this many days are settled (hidden from the sidebar). 0 disables.
	CONVERSATION_AUTO_SETTLE_DAYS: z.coerce.number().int().min(0).default(7),
	// An agent's unanswered question is dismissed after this many days. 0 disables.
	AGENT_QUESTION_TTL_DAYS: z.coerce.number().int().min(0).default(7),
	// Settled agent-run chats the user never replied to are deleted after this many days. 0 disables.
	AGENT_RUN_CHAT_RETENTION_DAYS: z.coerce.number().int().min(0).default(30),
	// Lets agent fetch tools (webfetch, fs_curl) reach localhost, private LAN and
	// link-local/metadata addresses. Off by default to prevent SSRF.
	ALLOW_PRIVATE_NETWORK_FETCH: boolFromString('false'),
	PORT: z.coerce.number().int().min(1).max(65535).default(3000),
	ORIGIN: z.string().url().optional(),
	// Web Push (VAPID). Without keys, a pair is generated once and stored in the
	// database. The subject is the contact push services (Apple in particular)
	// require: a `mailto:` address or an `https://` URL, never localhost.
	VAPID_PUBLIC_KEY: z.string().min(1).optional(),
	VAPID_PRIVATE_KEY: z.string().min(1).optional(),
	VAPID_SUBJECT: z
		.string()
		.regex(/^(mailto:.+@.+|https:\/\/.+)$/, {
			message: 'must be a mailto: address or https:// URL'
		})
		.optional(),
	APP_SECRET: z.string().min(16).optional(),
	// Artificial Analysis API key for model Intelligence Index scores. Optional: the key can
	// also be saved in Settings → Services; this one takes precedence when set.
	ARTIFICIAL_ANALYSIS_API_KEY: z.string().min(1).optional(),
	// Web search providers for the web_search tool. Optional: each can also be set in
	// Settings → Services; these take precedence when set.
	SEARXNG_URL: z.string().url().optional(),
	BRAVE_SEARCH_API_KEY: z.string().min(1).optional(),
	PERPLEXITY_API_KEY: z.string().min(1).optional(),
	// Google Maps Platform key (Places API (New) and Map Tiles API) for place search with
	// photos and reviews, and Google map tiles. Optional: it can also be saved in
	// Settings → Services; this one takes precedence when set.
	GOOGLE_MAPS_API_KEY: z.string().min(1).optional(),
	// Firecrawl key for rendering pages the fetch tool can't read on its own (bot walls,
	// JavaScript apps, PDFs). Optional: it can also be saved in Settings → Services; this one
	// takes precedence when set. FIRECRAWL_API_URL points at a self-hosted instance instead.
	FIRECRAWL_API_KEY: z.string().min(1).optional(),
	FIRECRAWL_API_URL: z.string().url().optional(),
	// Presidio analyzer URL, an optional self-hosted PII detector for the private data
	// check. Optional: it can also be set in Settings → Services; this one takes precedence.
	PRESIDIO_URL: z.string().url().optional(),
	// Playwright browser server (docker/browser/server.mjs, see docker-compose.yml) for
	// the browser tools. Unset: the tools are hidden. Its Playwright version must match ours.
	BROWSER_WS_URL: z.string().url().optional(),
	// Where Chatty's egress proxy for that browser listens. The browser reaches the web only
	// through it, so the address must be one the browser can reach and nothing else should.
	// Unset: loopback for a local browser, else Chatty's address on the browser's network.
	BROWSER_PROXY_HOST: z.string().min(1).optional(),
	BROWSER_PROXY_PORT: z.coerce.number().int().min(1).max(65535).default(3130),
	// Ports the browser may connect to (ignored with ALLOW_PRIVATE_NETWORK_FETCH).
	BROWSER_ALLOWED_PORTS: z
		.string()
		.default('80,443,8080,8443')
		.transform((v, ctx) => {
			const ports = v.split(',').map((p) => Number(p.trim()));
			if (ports.some((p) => !Number.isInteger(p) || p < 1 || p > 65535)) {
				ctx.addIssue({ code: 'custom', message: 'must be a comma-separated list of ports' });
				return z.NEVER;
			}
			return new Set(ports);
		}),
	// Open browser sessions (one per chat), across all users and per user.
	BROWSER_MAX_SESSIONS: z.coerce.number().int().min(1).default(4),
	BROWSER_MAX_SESSIONS_PER_USER: z.coerce.number().int().min(1).default(2)
});

export type Config = z.infer<typeof schema>;

function load(): Config {
	const parsed = schema.safeParse(process.env);
	if (!parsed.success) {
		const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
		throw new Error(`Invalid environment configuration: ${issues}`);
	}
	const c = parsed.data;
	if (c.OIDC_ONLY) {
		if (!c.OIDC_ISSUER || !c.OIDC_CLIENT_ID || !c.OIDC_CLIENT_SECRET) {
			throw new Error('OIDC_ONLY=true requires OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET');
		}
	}
	if (!!c.VAPID_PUBLIC_KEY !== !!c.VAPID_PRIVATE_KEY) {
		throw new Error('VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must be set together');
	}
	return c;
}

export const config = load();
