// Copying a message with its attachments. The clipboard can't hold arbitrary
// files from a web page, so the copy carries the text as plain text and as
// HTML; the HTML also lists the attachments (links for other apps) and marks
// them for Chatty, so pasting into a composer here attaches them again.

import { messageFiles, messageText } from './chat-history.js';
import type { FilePart } from './chat-send.js';

const MARKER = 'data-chatty-attachments';
// Only conversation attachments are fetched back on paste: clipboard HTML can
// come from any site, and it mustn't make us request arbitrary paths.
const ATTACHMENT_URL = /^\/api\/conversations\/[\w-]+\/attachments\/[\w-]+$/;

type MessageLike = Parameters<typeof messageFiles>[0];

function escapeHtml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

/** The HTML flavour of a copied message: its text, then links to its attachments. */
export function messageClipboardHtml(text: string, files: FilePart[], origin: string): string {
	// URI-encoded so the value survives the clipboard re-serializing the markup.
	const data = encodeURIComponent(JSON.stringify(files));
	const body = text ? `<div style="white-space:pre-wrap">${escapeHtml(text)}</div>` : '';
	const links = files
		.map((f) => `<li><a href="${escapeHtml(origin + f.url)}">${escapeHtml(f.filename)}</a></li>`)
		.join('');
	return `<div ${MARKER}="${data}">${body}<ul>${links}</ul></div>`;
}

/** The attachments a paste carries from a message copied in Chatty. */
export function pastedAttachments(html: string | null | undefined): FilePart[] {
	const match = html?.match(new RegExp(`${MARKER}="([^"]*)"`));
	if (!match) return [];
	let parsed: unknown;
	try {
		parsed = JSON.parse(decodeURIComponent(match[1]));
	} catch {
		return [];
	}
	if (!Array.isArray(parsed)) return [];
	return parsed.flatMap((p): FilePart[] => {
		if (!p || typeof p !== 'object') return [];
		const { url, mediaType, filename } = p as Record<string, unknown>;
		if (typeof url !== 'string' || !ATTACHMENT_URL.test(url)) return [];
		return [
			{
				type: 'file',
				url,
				mediaType: typeof mediaType === 'string' ? mediaType : '',
				filename: typeof filename === 'string' && filename ? filename : 'attachment'
			}
		];
	});
}

/** Copies a message's text (or the given part of it), plus its attachments when it has any. */
export async function copyMessage(
	message: MessageLike,
	text = messageText(message)
): Promise<void> {
	const files: FilePart[] = messageFiles(message).map((f) => ({
		type: 'file',
		url: f.url,
		mediaType: f.mediaType,
		filename: f.filename ?? 'attachment'
	}));
	if (files.length === 0 || typeof ClipboardItem === 'undefined') {
		await navigator.clipboard.writeText(text);
		return;
	}
	const html = messageClipboardHtml(text, files, location.origin);
	await navigator.clipboard.write([
		new ClipboardItem({
			'text/plain': new Blob([text], { type: 'text/plain' }),
			'text/html': new Blob([html], { type: 'text/html' })
		})
	]);
}

/** Downloads copied attachments so they can be attached (and uploaded) again. */
export async function fetchAttachments(parts: FilePart[]): Promise<File[]> {
	return Promise.all(
		parts.map(async (part) => {
			const res = await fetch(part.url);
			if (!res.ok) throw new Error(`Couldn’t load ${part.filename}`);
			const blob = await res.blob();
			return new File([blob], part.filename, { type: part.mediaType || blob.type });
		})
	);
}
