/**
 * Starts the user's sign-in to an OAuth MCP server. Usually sends the browser to the
 * server's sign-in page, which comes back to Settings → Connected apps.
 */
export async function startMcpSignIn(server: {
	id: string;
	name: string;
}): Promise<'connected' | 'redirecting'> {
	const res = await fetch(`/api/mcp-servers/${server.id}/oauth`, { method: 'POST' });
	const body = await res.json().catch(() => null);
	if (!res.ok) throw new Error(body?.message ?? `Couldn’t connect ${server.name}`);
	if (body.connected) return 'connected';
	window.location.assign(body.authorizeUrl);
	return 'redirecting';
}
