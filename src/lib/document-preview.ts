/** How the File widget previews a workspace file, and the parsing that needs. */

import {
	fileLanguage,
	fileMediaKind,
	filePreviewKind,
	type FileMediaKind
} from './coding-file-links.js';

export type PreviewKind = FileMediaKind | 'markdown' | 'table' | 'text';

/** The preview for the file at `path`, or null when there is none (Word, Excel, archives, …). */
export function previewKind(path: string): PreviewKind | null {
	const name = path.split('/').pop() ?? path;
	const media = fileMediaKind(name);
	if (media) return media;
	if (/\.(?:csv|tsv)$/i.test(name)) return 'table';
	if (filePreviewKind(name) === 'markdown') return 'markdown';
	return fileLanguage(name) || /\.(?:txt|log|ics|vcf)$/i.test(name) ? 'text' : null;
}

/** How much of a text file a preview loads. */
export const PREVIEW_BYTES = 100_000;

export interface PreviewText {
	text: string;
	/** Only the start of the file. */
	truncated: boolean;
}

/** `bytes` as text, or null when it isn't text. Files that aren't UTF-8 are read as Windows-1252 (Excel's CSVs). */
export function decodePreview(bytes: Uint8Array, truncated: boolean): PreviewText | null {
	if (bytes.includes(0)) return null;
	// The cut can fall inside a character or a line: end at the last whole line.
	const lineEnd = truncated ? bytes.lastIndexOf(10) : -1;
	const whole = lineEnd > 0 ? bytes.subarray(0, lineEnd) : bytes;
	let text: string;
	try {
		text = new TextDecoder('utf-8', { fatal: true }).decode(whole, { stream: truncated });
	} catch {
		text = new TextDecoder('windows-1252').decode(whole);
	}
	return { text, truncated };
}

/** Loads the start of the text file at `url`; null when it isn't text. Rejects when it can't be loaded. */
export async function loadPreviewText(
	url: string,
	signal: AbortSignal
): Promise<PreviewText | null> {
	const res = await fetch(url, { headers: { range: `bytes=0-${PREVIEW_BYTES - 1}` }, signal });
	// An empty file has no first byte to ask for.
	if (res.status === 416) return { text: '', truncated: false };
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	const total = Number(res.headers.get('content-range')?.split('/')[1]);
	const bytes = new Uint8Array(await res.arrayBuffer());
	return decodePreview(bytes, total > bytes.length);
}

/** Markdown without the metadata block (`---` … `---`) some files start with. */
export function withoutFrontMatter(markdown: string): string {
	return markdown.replace(/^\uFEFF?---\r?\n(?:.*\r?\n)*?---[ \t]*(?:\r?\n|$)/, '');
}

/** The separator the first line uses most outside quotes; German Excel writes `;`. */
function delimiterOf(text: string): string {
	const line = text.slice(0, text.search(/[\r\n]|$/)).replace(/"[^"]*"/g, '');
	const count = (d: string) => line.split(d).length;
	return [',', ';', '\t'].reduce((best, d) => (count(d) > count(best) ? d : best));
}

/** The first `maxRows` rows of a CSV or TSV file (quoted cells may hold separators and line breaks). */
export function parseDelimited(source: string, maxRows: number): string[][] {
	const text = source.replace(/^\uFEFF/, '');
	const delimiter = delimiterOf(text);
	const rows: string[][] = [];
	let row: string[] = [];
	let cell = '';
	let quoted = false;
	const endRow = () => {
		row.push(cell);
		cell = '';
		if (row.length > 1 || row[0].trim()) rows.push(row);
		row = [];
	};
	for (let i = 0; i < text.length && rows.length < maxRows; i++) {
		const c = text[i];
		if (quoted) {
			if (c !== '"') cell += c;
			else if (text[i + 1] === '"') cell += text[++i];
			else quoted = false;
		} else if (c === '"' && !cell) quoted = true;
		else if (c === delimiter) {
			row.push(cell);
			cell = '';
		} else if (c === '\n') endRow();
		else if (c !== '\r') cell += c;
	}
	if (rows.length < maxRows && (cell || row.length > 0)) endRow();
	return rows;
}
