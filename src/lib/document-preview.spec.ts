import { describe, expect, it } from 'vitest';
import {
	decodePreview,
	parseDelimited,
	previewKind,
	withoutFrontMatter
} from './document-preview.js';

const bytes = (s: string) => new TextEncoder().encode(s);

describe('previewKind', () => {
	it.each([
		['downloads/Invoice.PDF', 'pdf'],
		['notes.md', 'markdown'],
		['a.csv', 'table'],
		['run.log', 'text'],
		['letter.docx', null],
		['page.html', 'text'],
		['src/app.ts', 'text'],
		['shot.png', 'image'],
		['clip.mp4', 'video'],
		['pdf', null]
	])('%s: %s', (path, kind) => {
		expect(previewKind(path)).toBe(kind);
	});
});

describe('decodePreview', () => {
	it('ends a cut file at its last whole line', () => {
		expect(decodePreview(bytes('one\ntwo\nthr'), true)).toEqual({
			text: 'one\ntwo',
			truncated: true
		});
	});

	it('survives a cut inside a character', () => {
		expect(decodePreview(bytes('aé').subarray(0, 2), true)?.text).toBe('a');
	});

	it('reads Windows-1252 text, and refuses binary', () => {
		expect(decodePreview(new Uint8Array([0x4d, 0xfc, 0x6c, 0x6c]), false)?.text).toBe('Müll');
		expect(decodePreview(new Uint8Array([1, 0, 2]), false)).toBeNull();
	});
});

describe('parseDelimited', () => {
	it('reads quoted cells with separators, quotes and line breaks', () => {
		expect(parseDelimited('\uFEFFa,b\r\n"x, ""y""","1\n2"\r\n\r\nlast,', 10)).toEqual([
			['a', 'b'],
			['x, "y"', '1\n2'],
			['last', '']
		]);
	});

	it('finds the separator, and stops after enough rows', () => {
		expect(parseDelimited('Name;Preis\nTee;3,50\nBrot;2,10', 2)).toEqual([
			['Name', 'Preis'],
			['Tee', '3,50']
		]);
		expect(parseDelimited('a\tb', 5)).toEqual([['a', 'b']]);
		expect(parseDelimited('', 5)).toEqual([]);
	});
});

it('withoutFrontMatter drops only a leading metadata block', () => {
	expect(withoutFrontMatter('---\ntitle: x\n---\n# Hi\n---\n')).toBe('# Hi\n---\n');
	expect(withoutFrontMatter('# Hi\n---\nx\n---\n')).toBe('# Hi\n---\nx\n---\n');
});
