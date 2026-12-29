import { describe, expect, it } from 'vitest';
import {
	codingFileHref,
	fileLanguage,
	codingFileRawUrl,
	fileMediaKind,
	filePreviewKind,
	parseCodingFileHref,
	parseCodingFileRef,
	parseInlineCodeFileRef,
	readCodingFileParams,
	resolveRelativeFilePath,
	splitFilePath
} from './coding-file-links.js';

describe('filePreviewKind', () => {
	it('previews HTML and Markdown files only', () => {
		expect(filePreviewKind('page.html')).toBe('html');
		expect(filePreviewKind('PAGE.HTM')).toBe('html');
		expect(filePreviewKind('README.md')).toBe('markdown');
		expect(filePreviewKind('notes.markdown')).toBe('markdown');
		expect(filePreviewKind('app.ts')).toBeNull();
		expect(filePreviewKind('html')).toBeNull();
	});
});

describe('media files', () => {
	it('tells how each is shown, leaving text to the code view', () => {
		expect(fileMediaKind('clip.MP4')).toBe('video');
		expect(fileMediaKind('song.mp3')).toBe('audio');
		expect(fileMediaKind('shot.png')).toBe('image');
		expect(fileMediaKind('doc.pdf')).toBe('pdf');
		for (const name of ['a.ts', 'logo.svg', 'data.zip', 'mp4']) {
			expect(fileMediaKind(name)).toBeNull();
		}
	});

	it('builds the URL the bytes load from', () => {
		expect(codingFileRawUrl('c 1', String.raw`C:\a b.mp4`, { download: true })).toBe(
			'/api/coding/tasks/c%201/file/raw/a%20b.mp4?path=C%3A%5Ca+b.mp4&download=1'
		);
	});
});

describe('resolveRelativeFilePath', () => {
	it('resolves against POSIX and Windows folders', () => {
		expect(resolveRelativeFilePath('/home/me/repo', 'docs/a.md')).toBe('/home/me/repo/docs/a.md');
		expect(resolveRelativeFilePath('/home/me/repo/docs', '../img/b.png')).toBe(
			'/home/me/repo/img/b.png'
		);
		expect(resolveRelativeFilePath(String.raw`C:\repo\docs`, './a b.md')).toBe(
			String.raw`C:\repo\docs\a b.md`
		);
		expect(resolveRelativeFilePath('C:/repo', 'a%20b.png')).toBe('C:/repo/a b.png');
	});

	it('keeps line fragments and never climbs past the root', () => {
		expect(resolveRelativeFilePath('/repo', 'src/a.ts#L3')).toBe('/repo/src/a.ts#L3');
		expect(resolveRelativeFilePath(String.raw`C:\repo`, '../../../x.md')).toBe(String.raw`C:\x.md`);
	});

	it('leaves URLs, anchors and absolute paths alone', () => {
		for (const url of [
			'https://a.dev/x',
			'mailto:a@b.c',
			'#intro',
			'/etc/x',
			'C:/x.md',
			'~/x',
			''
		]) {
			expect(resolveRelativeFilePath('/repo', url)).toBeNull();
		}
	});
});

describe('parseCodingFileRef', () => {
	it('reads absolute paths with and without lines', () => {
		expect(parseCodingFileRef('/home/me/repo/src/http.ts:42')).toEqual({
			path: '/home/me/repo/src/http.ts',
			line: 42,
			endLine: null
		});
		expect(parseCodingFileRef(String.raw`C:\repo\src\a.ts`)).toEqual({
			path: String.raw`C:\repo\src\a.ts`,
			line: null,
			endLine: null
		});
		expect(parseCodingFileRef('C:/repo/Makefile:3:7')?.line).toBe(3);
		expect(parseCodingFileRef(String.raw`\\nas\share\a.md`)?.path).toBe(
			String.raw`\\nas\share\a.md`
		);
		expect(parseCodingFileRef('~/notes/todo.md')?.path).toBe('~/notes/todo.md');
	});

	it('reads ranges, GitHub-style anchors and file URLs', () => {
		expect(parseCodingFileRef('/r/a.ts:3-9')).toEqual({ path: '/r/a.ts', line: 3, endLine: 9 });
		expect(parseCodingFileRef('src/a.ts#L3-L9')).toEqual({ path: 'src/a.ts', line: 3, endLine: 9 });
		expect(parseCodingFileRef('src/a.ts#L5C2')).toEqual({
			path: 'src/a.ts',
			line: 5,
			endLine: null
		});
		expect(parseCodingFileRef('/r/a.ts:9-3')?.endLine).toBeNull();
		expect(parseCodingFileRef('file:///C:/repo/a%20b.ts:4')).toEqual({
			path: 'C:/repo/a b.ts',
			line: 4,
			endLine: null
		});
		expect(parseCodingFileRef('/C:/repo/a.ts')?.path).toBe('C:/repo/a.ts');
	});

	it('reads workspace-relative paths', () => {
		expect(parseCodingFileRef('src/lib/a.svelte')?.path).toBe('src/lib/a.svelte');
		expect(parseCodingFileRef('README.md')?.path).toBe('README.md');
		expect(parseCodingFileRef('./scripts/run:12')?.path).toBe('./scripts/run');
		expect(parseCodingFileRef('.env')?.path).toBe('.env');
	});

	it('leaves web and app links alone', () => {
		for (const href of [
			'https://example.com/a.ts',
			'mailto:me@example.com',
			'//cdn.example.com/a.js',
			'#section',
			'?tab=2',
			'/settings',
			'/chat/abc',
			'example.com',
			'docs.example.io/guide',
			'src/a.md#intro',
			'',
			't3-thread://v2/a/b'
		]) {
			expect(parseCodingFileRef(href), href).toBeNull();
		}
	});
});

describe('codingFileHref', () => {
	it('round-trips through the chat URL', () => {
		const ref = { path: String.raw`C:\repo\a b.ts`, line: 3, endLine: 9 };
		const href = codingFileHref('c-1', ref);
		expect(href.startsWith('/chat/c-1?file=')).toBe(true);
		expect(parseCodingFileHref(href, 'c-1')).toEqual(ref);
		expect(parseCodingFileHref(href, 'c-2')).toBeNull();
		expect(parseCodingFileHref('/chat/c-1', 'c-1')).toBeNull();
	});

	it('drops invalid lines', () => {
		expect(readCodingFileParams(new URLSearchParams('file=a.ts&line=0&end=4'))).toEqual({
			path: 'a.ts',
			line: null,
			endLine: null
		});
		expect(readCodingFileParams(new URLSearchParams('line=4'))).toBeNull();
	});
});

describe('file helpers', () => {
	it('splits paths of either separator', () => {
		expect(splitFilePath(String.raw`C:\repo\src\a.ts`)).toEqual({
			name: 'a.ts',
			dir: String.raw`C:\repo\src`
		});
		expect(splitFilePath('/r/a.ts')).toEqual({ name: 'a.ts', dir: '/r' });
		expect(splitFilePath('a.ts')).toEqual({ name: 'a.ts', dir: '' });
	});

	it('maps extensions to highlighter languages', () => {
		expect(fileLanguage('a.ts')).toBe('typescript');
		expect(fileLanguage('Page.SVELTE')).toBe('svelte');
		expect(fileLanguage('Dockerfile')).toBe('docker');
		expect(fileLanguage('notes')).toBeNull();
		expect(fileLanguage('a.unknownext')).toBeNull();
	});
});

describe('parseInlineCodeFileRef', () => {
	it('reads code spans that name a file by folder or line', () => {
		expect(parseInlineCodeFileRef('src/a.ts:42')).toEqual({
			path: 'src/a.ts',
			line: 42,
			endLine: null
		});
		expect(parseInlineCodeFileRef('README.md:3')?.path).toBe('README.md');
		expect(parseInlineCodeFileRef(String.raw`C:\repo\a.svelte`)?.path).toBe(
			String.raw`C:\repo\a.svelte`
		);
		expect(parseInlineCodeFileRef('.github/workflows/ci.yml')?.path).toBe(
			'.github/workflows/ci.yml'
		);
		expect(parseInlineCodeFileRef('Dockerfile:12')?.line).toBe(12);
		expect(parseInlineCodeFileRef('Makefile')).toBeNull();
	});

	it('leaves other code alone', () => {
		for (const code of [
			'user.name',
			'package.json',
			'pnpm test:unit',
			'$lib/coding-diff.ts',
			'@lucide/svelte/icons/copy',
			'node:fs/promises',
			'text/html',
			'1.5/2.0',
			'a.b.c()',
			'https://example.com/a.ts'
		]) {
			expect(parseInlineCodeFileRef(code), code).toBeNull();
		}
	});
});
