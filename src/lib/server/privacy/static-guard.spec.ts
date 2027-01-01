/**
 * Every model call must go through a privacy choke point. This test fails when
 * a model call, a provider factory or a raw `fetch` shows up in a file that
 * isn't listed below, so new code can't skip the check by accident. Adding a
 * file here means checking that its calls pass a `Privacy` (or carry no user
 * data) first.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = path.join(process.cwd(), 'src');

/** Files that call the AI SDK directly; each resolves its model with a Privacy. */
const MODEL_CALL_FILES = new Set([
	'lib/server/agents/stepCompaction.ts',
	'lib/server/chat/compact.ts',
	'lib/server/chat/handoff.ts',
	'lib/server/chat/service.ts',
	'lib/server/chat/title.ts',
	'lib/server/mcp/servers/image.ts',
	'lib/server/proxy/handler.ts'
]);

/** Provider factories (`@ai-sdk/anthropic` etc.) are only built behind resolveModel. */
const PROVIDER_FACTORY_FILES = new Set(['lib/server/llm/registry.ts']);

/**
 * Server files that call `fetch`/`safeFetch` themselves, and why that's fine:
 * none of them carries a prompt to a model provider outside the choke points.
 */
const FETCH_FILES: Record<string, string> = {
	'lib/server/decisions/handler.ts': 'forwardDecisions: filterTargets + assertModelAllowed',
	'lib/server/privacy/presidio.ts': "the admin's own Presidio instance, no model provider",
	'lib/server/speech/transcriber.ts': 'resolveAudioEndpoint checks privacy',
	'lib/server/speech/synthesizer.ts': 'resolveAudioEndpoint checks privacy',
	'lib/server/speech/voices.ts': 'voice listing, no content',
	'lib/server/llm/registry.ts': 'model listing, no content',
	'lib/server/llm/lmstudio.ts': 'model probe, no content',
	'lib/server/llm/openrouterCredits.ts': 'the provider balance, no content',
	'lib/server/llm/openrouterImage.ts': 'built by resolveImageModel, which checks privacy',
	'lib/server/mcp/oauth.ts': 'OAuth discovery and tokens, no content',
	'lib/server/mcp/access.ts': 'transport of personal MCP servers; tools are not restricted',
	'lib/server/t3/client.ts': 'coding chats are never private',
	'lib/server/net/safeFetch.ts': 'the guarded fetch itself',
	'lib/server/net/favicon.ts': 'site icons only, no chat content',
	'lib/server/net/remote-image.ts': 'images tool results returned, no chat content',
	'lib/server/mcp/servers/weather.ts': 'a tool; tools are not restricted',
	'lib/server/mcp/servers/webfetch.ts': 'a tool; tools are not restricted',
	'lib/server/mcp/servers/fs.ts': 'fs_curl, a tool; tools are not restricted',
	'lib/server/websearch/providers.ts': 'web_search, a tool; tools are not restricted',
	'lib/server/websearch/service.ts': 'web_search (a tool) and admin setup',
	'lib/server/maps/google.ts': 'search_places (a tool), map tiles and photos, no chat content',
	'lib/server/maps/service.ts': 'search_places (a tool), map tiles, photos and admin setup',
	'lib/server/paperless/client.ts': 'reads the user’s own Paperless (a tool), no chat content',
	'lib/server/scrape/firecrawl.ts': 'page rendering for fetch (a tool); credits, no content',
	'lib/server/scrape/service.ts': 'page rendering for fetch (a tool) and admin setup',
	'lib/server/skills/gitImport.ts': 'started by the user, no chat content',
	'lib/server/benchmarks/artificial-analysis.ts': 'model scores only, no user data'
};

const MODEL_CALL =
	/\b(streamText|generateText|generateImage|generateObject|streamObject|embedMany|embed)\(/;
const PROVIDER_FACTORY = /from ['"]@ai-sdk\/(?!mcp['"]|svelte['"]|provider['"]|provider-utils['"])/;
/** A call of the global fetch, or passing it on (e.g. a `fetchImpl = fetch` default). */
const FETCH =
	/(?:^|[^\w.])(?:safeFetch|lanFetch|fetch)\(|=\s*(?:safeFetch|lanFetch|fetch)(?![\w(])/;

async function sourceFiles(dir: string): Promise<string[]> {
	const entries = await fs.readdir(dir, { withFileTypes: true, recursive: true });
	return entries
		.filter((e) => e.isFile() && /\.(ts|svelte)$/.test(e.name))
		.map((e) => path.join(e.parentPath, e.name))
		.filter((file) => !/\.(spec|test|eval)\.ts$/.test(file));
}

const rel = (file: string) => path.relative(SRC, file).split(path.sep).join('/');

// These scan every source file, which can take a while under a busy test run.
describe('privacy static guard', { timeout: 30_000 }, () => {
	it('keeps model calls and provider factories in allowlisted files', async () => {
		const offenders: string[] = [];
		for (const file of await sourceFiles(SRC)) {
			const text = await fs.readFile(file, 'utf8');
			const name = rel(file);
			if (MODEL_CALL.test(text) && !MODEL_CALL_FILES.has(name))
				offenders.push(`model call: ${name}`);
			if (PROVIDER_FACTORY.test(text) && !PROVIDER_FACTORY_FILES.has(name)) {
				offenders.push(`provider factory: ${name}`);
			}
		}
		expect(offenders).toEqual([]);
	});

	it('keeps raw fetch in server code to allowlisted files', async () => {
		const offenders: string[] = [];
		for (const file of await sourceFiles(path.join(SRC, 'lib/server'))) {
			const text = await fs.readFile(file, 'utf8');
			const name = rel(file);
			if (FETCH.test(text) && !(name in FETCH_FILES)) offenders.push(name);
		}
		expect(offenders).toEqual([]);
	});

	it('lists no file that no longer needs it', async () => {
		const stale: string[] = [];
		for (const name of [
			...MODEL_CALL_FILES,
			...PROVIDER_FACTORY_FILES,
			...Object.keys(FETCH_FILES)
		]) {
			const text = await fs.readFile(path.join(SRC, name), 'utf8').catch(() => '');
			if (!MODEL_CALL.test(text) && !PROVIDER_FACTORY.test(text) && !FETCH.test(text)) {
				stale.push(name);
			}
		}
		expect(stale).toEqual([]);
	});
});

/**
 * Server files that read a conversation's private flag, and why each sees a
 * settled one. The automatic chat check (chat-check.ts) can make a chat private
 * just after its turn: readers after a turn wait for `settledChatCheck`, and
 * readers inside a turn are covered by prepareTurn waiting for it first.
 */
const PRIVACY_FLAG_READERS: Record<string, string> = {
	'lib/server/privacy/policy.ts': 'the helpers themselves; callers re-read the flag when they act',
	'lib/server/privacy/background.ts': 'title and compaction, chained behind settledChatCheck',
	'lib/server/privacy/taint.ts': 'a turn, after prepareTurn waited for the check',
	'lib/server/privacy/chat-check.ts': 'the check itself',
	'lib/server/agents/events.ts': 'emitAgentEvent waits for settledChatCheck',
	'lib/server/push/notices.ts': 'the push dispatcher waits for settledChatCheck',
	'lib/server/agents/subagents.ts': 'runs inside a turn',
	'lib/server/mcp/servers/agents.ts': 'a tool, inside a turn',
	'lib/server/mcp/servers/fs.ts': 'a tool, inside a turn',
	'lib/server/mcp/servers/memory.ts': 'a tool, inside a turn',
	'lib/server/db/repo/conversations.ts':
		'public searches leave out chats whose check is running (inFlightChatChecks)',
	'lib/server/db/repo/agent-runs.ts':
		'the last alert leaves out chats whose check is running (inFlightChatChecks)',
	'lib/server/agents/builtin.ts': 'which memory pass ran last; a late flip only moves the window',
	'lib/server/memory/legacyPreferences.ts':
		'counts finished cleanup runs, whose pass chats are private from creation',
	'lib/server/t3/thread-state.ts': 'coding chats only, which are never checked',
	'lib/server/chat/export.ts': "the user's own download"
};

const FLAG_READ =
	/\b(isPrivateContext|isConversationPrivate)\(|\bc\.private\b|\bconversations?\.private\b|FROM conversations WHERE[^']*private|SELECT private[^']*FROM conversations/;

describe('readers of the conversation private flag', { timeout: 30_000 }, () => {
	it('are all listed with why they see a settled flag', async () => {
		const unlisted: string[] = [];
		for (const file of await sourceFiles(path.join(SRC, 'lib/server'))) {
			const name = rel(file);
			if (FLAG_READ.test(await fs.readFile(file, 'utf8')) && !(name in PRIVACY_FLAG_READERS)) {
				unlisted.push(name);
			}
		}
		expect(unlisted).toEqual([]);
	});

	it('lists no file that no longer reads it', async () => {
		const stale: string[] = [];
		for (const name of Object.keys(PRIVACY_FLAG_READERS)) {
			const text = await fs.readFile(path.join(SRC, name), 'utf8').catch(() => '');
			if (!FLAG_READ.test(text)) stale.push(name);
		}
		expect(stale).toEqual([]);
	});
});

describe('conversation privacy is decided by every creator', { timeout: 30_000 }, () => {
	it('passes `private` in every production createConversation call', async () => {
		const missing: string[] = [];
		for (const file of await sourceFiles(SRC)) {
			const text = await fs.readFile(file, 'utf8');
			if (rel(file) === 'lib/server/db/repo/conversations.ts') continue;
			for (const match of text.matchAll(/createConversation\(([\s\S]*?)\n\t*\}\)/g)) {
				if (!/\bprivate:/.test(match[1])) missing.push(rel(file));
			}
		}
		expect(missing).toEqual([]);
	});
});
