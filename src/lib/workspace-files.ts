/**
 * Files in a chat's workspace (what the `fs_*` and `code_exec` tools read and
 * write), served to the browser by `/api/chat/[id]/workspace-files/[...path]`.
 * That route only serves the conversation's own workspace and refuses paths
 * that leave it, so showing one is a same-origin request that can't leak
 * anything to a third party.
 */

/**
 * `v` as a path inside the workspace (`shot.png`, `./out/chart.png`), or null
 * when it is something else: a URL, an absolute or home path, a query or
 * fragment, or one that climbs out with `..`.
 */
export function workspaceFilePath(v: unknown): string | null {
	if (typeof v !== 'string') return null;
	const s = v.trim().replace(/^(?:\.\/)+/, '');
	if (!s || s.includes('\0') || /^[/\\~#?]/.test(s)) return null;
	// A scheme (`https:`, `data:`) or a drive letter (`C:`).
	if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return null;
	if (s.split(/[/\\]/).some((part) => part === '..')) return null;
	return s.replaceAll('\\', '/');
}

/** Where the browser loads the workspace file at `path` (as `workspaceFilePath` gives it). */
export function workspaceFileUrl(conversationId: string, path: string): string {
	const encoded = path.split('/').map(encodeURIComponent).join('/');
	return `/api/chat/${encodeURIComponent(conversationId)}/workspace-files/${encoded}`;
}
