/** The pieces of messenger text that Markdown and widgets share. */

/** `text` between `marker`s, line by line: messengers only format within one, and not next to a space. */
export function wrap(text: string, marker: string): string {
	return text.replace(/^([^\S\n]*)(\S(?:.*\S)?)/gm, `$1${marker}$2${marker}`);
}

/** Links others can open; the app's own pages need a sign-in. */
export const isPublicUrl = (url: string) => /^https?:\/\//i.test(url);

/** A link as its text and address, or only one of them when that says it all. */
export function linkText(text: string, url: string): string {
	const label = text.trim();
	if (/^(?:mailto|tel):/i.test(url)) {
		const address = url.replace(/^[a-z]+:/i, '').replace(/\?.*$/, '');
		return !label || label === address ? address : `${label} (${address})`;
	}
	if (!isPublicUrl(url)) return label;
	const bare = (s: string) => s.replace(/^https?:\/\//i, '').replace(/\/$/, '');
	return !label || bare(label) === bare(url) ? url : `${label} (${url})`;
}

/** One block per row, titled by its first cell: columns don't line up on a phone. */
export function tableText(header: string[], rows: string[][]): string {
	if (rows.length === 0) return header.filter(Boolean).join(', ');
	if (header.length === 1) {
		const items = rows.map(([cell]) => `- ${cell}`).join('\n');
		return header[0] ? `${wrap(header[0], '*')}\n${items}` : items;
	}
	return rows
		.map(([title, ...cells]) => {
			const lines = cells.flatMap((cell, i) => {
				if (!cell) return [];
				const label = header[i + 1];
				return [`- ${label ? `${label}: ` : ''}${cell.replace(/\n/g, ' ')}`];
			});
			return [title && wrap(title.replace(/\n/g, ' '), '*'), ...lines].filter(Boolean).join('\n');
		})
		.filter(Boolean)
		.join('\n\n');
}
