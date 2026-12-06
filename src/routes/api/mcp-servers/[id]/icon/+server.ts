import { error } from '@sveltejs/kit';
import { requireUser } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import { getMcpServer, isMcpServerVisibleTo } from '$lib/server/db/repo/mcp-servers.js';
import { sourceHostKey } from '$lib/server/db/repo/source-sites.js';
import { untrustedFileHeaders } from '$lib/server/http/untrustedFile.js';
import { loadSiteIcon } from '$lib/server/net/favicon.js';
import { lanFetch } from '$lib/server/net/safeFetch.js';
import type { RequestHandler } from './$types';

/**
 * The favicon of a remote MCP server's site, for the Connected apps list. Uses the
 * same search and cache as the source cards' /api/favicon, looked up at the server's
 * own origin (port included), and like the MCP connection itself over `lanFetch`, as
 * personal servers often live on the LAN. Cached under an `mcp:` key so these icons
 * never answer a source card's lookup. Only servers the user can see are served;
 * failures are a bodyless 404 so the list falls back to its plug icon.
 */
export const GET: RequestHandler = async ({ locals, params }) => {
	const user = requireUser(locals);
	const server = getMcpServer(getDb(), params.id);
	if (!server || !isMcpServerVisibleTo(server, user.id)) error(404, { message: 'Not found' });
	if (!server.url || !URL.canParse(server.url)) return notFound();
	const url = new URL(server.url);
	if (url.protocol !== 'https:' && url.protocol !== 'http:') return notFound();
	const host = `mcp:${sourceHostKey(url.hostname)}${url.port ? `:${url.port}` : ''}`;
	const icon = await loadSiteIcon(
		{ host, origin: url.origin, faviconUrl: null },
		{ fetcher: lanFetch }
	);
	if (!icon) return notFound();
	return new Response(new Uint8Array(icon.body), {
		headers: {
			'content-type': icon.type,
			'cache-control': 'private, max-age=86400',
			...untrustedFileHeaders(icon.type)
		}
	});
};

function notFound(): Response {
	return new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } });
}
