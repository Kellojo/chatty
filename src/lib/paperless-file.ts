// Paperless documents a reply fetched for the user (the `paperless_file` tool). The chat shows
// their file cards itself, so they don't depend on the model writing them.

import { isToolPart, toolName, type PartLike } from '$lib/components/app/timeline.js';

interface DocumentFile {
	name: string;
	/** `paperless:<id>`, or in the chat's workspace for a copy made by earlier versions. */
	path: string;
}

function readFile(output: unknown): DocumentFile | null {
	const result = output as { isError?: unknown; content?: { text?: unknown }[] } | null | undefined;
	const text = result?.content?.[0]?.text;
	if (result?.isError || typeof text !== 'string') return null;
	try {
		const { name, path } = JSON.parse(text) as Partial<DocumentFile>;
		return typeof name === 'string' && typeof path === 'string' ? { name, path } : null;
	} catch {
		return null;
	}
}

/** The fetched documents the reply's own text doesn't show, each once. */
export function unshownDocuments(parts: PartLike[]): DocumentFile[] {
	const files = new Map<string, DocumentFile>();
	for (const part of parts) {
		if (!isToolPart(part) || toolName(part) !== 'paperless_file') continue;
		const file = part.state === 'output-available' ? readFile(part.output) : null;
		if (file) files.set(file.path, file);
	}
	if (!files.size) return [];
	const text = parts
		.map((p) => (p.type === 'text' ? ((p as { text?: string }).text ?? '') : ''))
		.join('\n');
	return [...files.values()].filter((file) => !text.includes(JSON.stringify(file.path)));
}

/** A widget program with a card for each file. */
export function fileCards(files: DocumentFile[]): string {
	const cards = files.map((f) => `File(${JSON.stringify(f.name)}, ${JSON.stringify(f.path)})`);
	return `\`\`\`openui\nroot = Col([${cards.join(', ')}])\n\`\`\``;
}
