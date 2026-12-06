import { OPENUI_FENCES } from '$lib/openui/library.js';

// An opening fence (up to 3 spaces, 3+ backticks or tildes) whose info string is an OpenUI language.
const OPENUI_FENCE = /^( {0,3})(`{3,}|~{3,})[ \t]*(?:openui-lang|openui)(?=[\s`]|$)/gim;

/**
 * Markdown from a Markdown component, with its OpenUI fences shown as plain
 * code: a program inside a program would render recursively.
 */
export function inertOpenUIFences(text: string): string {
	return text.replace(OPENUI_FENCE, '$1$2text');
}

/** A safe fence language: a short identifier, else none. OpenUI shows as plain text. */
export function fenceLanguage(language: string | undefined): string {
	const lang = language?.trim().toLowerCase() ?? '';
	if ((OPENUI_FENCES as readonly string[]).includes(lang)) return 'text';
	return /^[\w+#.-]{1,32}$/.test(lang) ? lang : '';
}

/** `code` as one fenced block, its fence longer than any backtick run inside. */
export function codeFence(code: string, language?: string): string {
	const longest = Math.max(0, ...[...code.matchAll(/`+/g)].map((m) => m[0].length));
	const fence = '`'.repeat(Math.max(3, longest + 1));
	return `${fence}${fenceLanguage(language)}\n${code.replace(/\n$/, '')}\n${fence}`;
}
