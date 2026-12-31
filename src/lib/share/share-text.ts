/**
 * Markdown as text for messengers: WhatsApp's own markup (`*bold*`, `_italic_`,
 * `~strike~`), which stays readable in apps that show it as typed. What it can't express
 * is written out: headings as bold lines, tables as one block per row, links with their
 * address. Server-free; loaded on demand (`web-share.ts`), as it brings the parser along.
 */
import { Marked, type Token, type Tokens } from 'marked';
import { OPENUI_FENCES } from '$lib/openui/library.js';
import { fenceStrayLinks } from '$lib/openui/stray-links.js';
import { mathText } from './math-text.js';
import { openuiShareText } from './openui-share-text.js';
import { isPublicUrl, linkText, tableText, wrap } from './share-format.js';

/** Math as the chat reads it: `$$…$$` anywhere, and nothing inside it is markup. */
const parser = new Marked({
	extensions: [
		{
			name: 'math',
			level: 'inline',
			start: (src) => {
				const at = src.indexOf('$$');
				return at < 0 ? undefined : at;
			},
			tokenizer(src) {
				const match = /^\$\$([^$]+)\$\$/.exec(src);
				return match ? { type: 'math', raw: match[0], text: match[1].trim() } : undefined;
			}
		}
	]
});

const ENTITIES: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	nbsp: ' '
};
const decode = (text: string) =>
	text.replace(
		/&(?:#(\d{1,6})|#x([\da-f]{1,5})|(amp|lt|gt|quot|apos|nbsp));/gi,
		(all, dec, hex, name) => {
			if (name) return ENTITIES[name.toLowerCase()];
			const code = dec ? Number(dec) : parseInt(hex, 16);
			return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
		}
	);

const stripTags = (html: string) =>
	decode(
		html
			.replace(/<!--[\s\S]*?(?:-->|$)/g, '')
			.replace(/<br\s*\/?>/gi, '\n')
			.replace(/<\/?[a-z][^>]*>/gi, '')
	);

/** A token's children; the parser's types leave them out for some kinds. */
const childrenOf = (token: Token): Token[] | undefined =>
	'tokens' in token ? token.tokens : undefined;

/** `bold`: already inside bold text, where a second pair of `*` would end it. */
function inline(tokens: readonly Token[] | undefined, bold = false): string {
	return (tokens ?? [])
		.map((token): string => {
			switch (token.type) {
				case 'strong': {
					const text = inline(token.tokens, true);
					return bold ? text : wrap(text, '*');
				}
				case 'em':
					return wrap(inline(token.tokens, bold), '_');
				case 'del':
					return wrap(inline(token.tokens, bold), '~');
				case 'codespan':
					return `\`${token.text}\``;
				case 'br':
					return '\n';
				case 'link':
					return linkText(inline(token.tokens, bold), token.href);
				case 'image':
					return isPublicUrl(token.href)
						? linkText(token.text || 'Image', token.href)
						: `[${token.text || 'Image'}]`;
				case 'html':
					return stripTags(token.raw);
				case 'math':
					return mathText(token.text);
				case 'escape':
					return token.text;
				default:
					return childrenOf(token)
						? inline(childrenOf(token), bold)
						: decode('text' in token ? String(token.text) : token.raw);
			}
		})
		.join('');
}

function list(token: Tokens.List): string {
	const start = Number(token.start) || 1;
	return token.items
		.map((item, i) => {
			const marker = item.task
				? item.checked
					? '☑ '
					: '☐ '
				: token.ordered
					? `${start + i}. `
					: '- ';
			const body = blocks(item.tokens).join('\n');
			return marker + body.replace(/\n(?=.)/g, '\n  ');
		})
		.join('\n');
}

function code(token: Tokens.Code): string {
	const language = token.lang?.trim().split(/\s/)[0].toLowerCase() ?? '';
	if ((OPENUI_FENCES as readonly string[]).includes(language))
		return openuiShareText(token.text, markdownToShareText);
	if (language === 'mermaid') return '[Diagram]';
	return `\`\`\`\n${token.text}\n\`\`\``;
}

function blocks(tokens: readonly Token[]): string[] {
	return tokens
		.map((token): string => {
			switch (token.type) {
				case 'space':
				case 'def':
					return '';
				case 'heading':
					return wrap(inline(token.tokens, true), '*');
				case 'hr':
					return '———';
				case 'list':
					return list(token as Tokens.List);
				case 'code':
					return code(token as Tokens.Code);
				case 'blockquote':
					return blocks(token.tokens ?? [])
						.join('\n')
						.replace(/^/gm, '> ');
				case 'table': {
					const { header, rows } = token as Tokens.Table;
					return tableText(
						header.map((cell) => inline(cell.tokens, true)),
						// The first cell becomes the row's bold title.
						rows.map((row) => row.map((cell, i) => inline(cell.tokens, i === 0 && row.length > 1)))
					);
				}
				case 'html':
					return stripTags(token.raw);
				default:
					return inline(childrenOf(token) ?? [token]);
			}
		})
		.map((text) => text.replace(/^\n+|\s+$/g, ''))
		.filter(Boolean);
}

/** `markdown` as text to send in a messenger. */
export function markdownToShareText(markdown: string): string {
	return blocks(parser.lexer(fenceStrayLinks(markdown))).join('\n\n');
}
