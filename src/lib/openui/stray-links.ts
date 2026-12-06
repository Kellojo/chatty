/**
 * A sources line the model wrote as text instead of in its ```openui fence,
 * `Links([https://a.example, "https://b.example"])` on a line of its own, as
 * the sources card it meant: a fence of its own. Lines inside code fences and
 * lines with anything else on them are left alone. Server-free.
 */
const STRAY_LINKS = /^[ \t]*Links\(\[([^\n]*)\]\)[ \t]*$/;
const URL = /https?:\/\/[^\s,"'\])]+/g;
const FENCE = /^[ \t]*(`{3,}|~{3,})/;

export function fenceStrayLinks(markdown: string): string {
	if (!markdown.includes('Links([')) return markdown;
	let fence: string | null = null;
	let changed = false;
	const lines = markdown.split('\n').map((line) => {
		const marker = FENCE.exec(line)?.[1];
		if (marker) {
			if (fence === null) fence = marker;
			else if (marker[0] === fence[0] && marker.length >= fence.length) fence = null;
			return line;
		}
		if (fence !== null) return line;
		const list = STRAY_LINKS.exec(line)?.[1];
		const urls = list?.match(URL);
		if (!urls) return line;
		changed = true;
		return [
			'```openui',
			`root = Col([Links([${urls.map((u) => JSON.stringify(u)).join(', ')}])])`,
			'```'
		].join('\n');
	});
	return changed ? lines.join('\n') : markdown;
}
