// A Paperless document as a File's path: `paperless:226`. The browser loads it through Chatty
// from the user's own Paperless each time, so the chat holds no copy.

export const paperlessPath = (id: number): string => `paperless:${id}`;

/**
 * Where the browser loads the document at `path` and its picture, and `page`, which leads to
 * the document in Paperless itself. Null for any other path.
 */
export function paperlessUrls(
	path: string
): { page: string; file: string; thumbnail: string } | null {
	const id = path.match(/^paperless:([1-9]\d{0,9})$/)?.[1];
	if (!id) return null;
	const base = `/api/paperless/documents/${id}`;
	return { page: base, file: `${base}/file`, thumbnail: `${base}/thumb` };
}
