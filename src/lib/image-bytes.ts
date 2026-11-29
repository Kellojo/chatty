/**
 * Size in bytes of the file behind an image URL, or null when it can't be told.
 * Reads a data: URL directly, asks a blob: URL for its blob, and otherwise uses the
 * resource timing of the load that already happened, falling back to a HEAD request.
 */
export async function imageFileSize(src: string, signal?: AbortSignal): Promise<number | null> {
	if (src.startsWith('data:')) return dataUrlSize(src);
	try {
		if (src.startsWith('blob:')) return (await (await fetch(src, { signal })).blob()).size;
		const url = new URL(src, location.href).href;
		const timed = performance
			.getEntriesByName(url, 'resource')
			.map((e) => (e as PerformanceResourceTiming).decodedBodySize)
			.find((n) => n > 0);
		if (timed) return timed;
		const res = await fetch(url, { method: 'HEAD', signal });
		const length = Number(res.headers.get('content-length'));
		return res.ok && length > 0 ? length : null;
	} catch {
		return null;
	}
}

/** Decoded payload size of a data: URL, without decoding it. */
export function dataUrlSize(src: string): number | null {
	const comma = src.indexOf(',');
	if (comma < 0) return null;
	const data = src.slice(comma + 1);
	if (!/;base64$/i.test(src.slice(0, comma))) {
		try {
			return new TextEncoder().encode(decodeURIComponent(data)).length;
		} catch {
			return null;
		}
	}
	const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
	return Math.floor((data.length * 3) / 4) - padding;
}
