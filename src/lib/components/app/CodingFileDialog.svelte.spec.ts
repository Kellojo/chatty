import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import '../../../routes/layout.css';
import Harness from './__shots__/CodingFileHarness.svelte';

const FILE = {
	absolutePath: '/wt/t1/src/http.ts',
	workspacePath: 'src/http.ts',
	exists: true,
	contents: 'const a = 1;\nconst b = 2;\nconst c = 3;\n',
	byteLength: 39,
	truncated: false
};
const DIFF = {
	sources: [
		{
			kind: 'working-tree',
			title: 'Uncommitted changes',
			baseRef: null,
			truncated: false,
			files: [
				{
					path: 'src/http.ts',
					previousPath: null,
					status: 'modified',
					additions: 1,
					deletions: 1,
					binary: false,
					truncated: false,
					lines: [
						{ kind: 'hunk', text: '@@ -1,3 +1,3 @@' },
						{ kind: 'context', text: 'const a = 1;' },
						{ kind: 'del', text: 'const b = 0;' },
						{ kind: 'add', text: 'const b = 2;' },
						{ kind: 'context', text: 'const c = 3;' }
					]
				}
			]
		}
	]
};

function stubT3(file: unknown = FILE, status = 200) {
	const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
		const url = String(input);
		if (url.endsWith('/diff')) return Response.json(DIFF);
		return Response.json(file, { status });
	});
	vi.stubGlobal('fetch', fetchMock);
	return fetchMock;
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('coding file links', () => {
	it('opens a linked file at its line, with the lines the task changed', async () => {
		const fetchMock = stubT3();
		const screen = render(Harness, { content: 'See [http.ts:2](/wt/t1/src/http.ts:2).' });
		const link = screen.getByRole('link', { name: 'http.ts:2' });
		await expect
			.element(link)
			.toHaveAttribute('href', '/chat/c-1?file=%2Fwt%2Ft1%2Fsrc%2Fhttp.ts&line=2');
		await link.click();

		const dialog = screen.getByRole('dialog');
		await expect.element(dialog.getByText('Line 2', { exact: true })).toBeVisible();
		await expect.element(dialog.getByText('const c = 3;')).toBeVisible();
		expect(fetchMock).toHaveBeenCalledWith(
			'/api/coding/tasks/c-1/file?path=%2Fwt%2Ft1%2Fsrc%2Fhttp.ts',
			expect.objectContaining({ signal: expect.any(AbortSignal) })
		);
		const line2 = dialog.element().querySelector('[data-line="2"]');
		expect(line2?.className).toContain('bg-amber-400/25');
		// Highlighted even though the chat has no code block that loaded the highlighter.
		await expect
			.poll(() => dialog.element().querySelector('[data-line="1"] span[style*="color"]'), {
				timeout: 10_000
			})
			.toBeTruthy();

		await dialog.getByRole('button', { name: /Changes/ }).click();
		await expect.element(dialog.getByText('const b = 0;')).toBeVisible();
	});

	it("shows T3's reason when a file can't be opened", async () => {
		stubT3({ message: "This is a binary file, so it can't be shown." }, 422);
		const screen = render(Harness, { content: '[logo](/wt/t1/logo.bin)' });
		await screen.getByRole('link', { name: 'logo' }).click();
		await expect
			.element(screen.getByText("This is a binary file, so it can't be shown."))
			.toBeVisible();
		await expect.element(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
	});

	it('keeps Windows paths intact', async () => {
		stubT3();
		const screen = render(Harness, { content: String.raw`[a.ts](C:\me\.t3\a.ts:4)` });
		await expect
			.element(screen.getByRole('link', { name: 'a.ts' }))
			.toHaveAttribute(
				'href',
				`/chat/c-1?file=${encodeURIComponent(String.raw`C:\me\.t3\a.ts`)}&line=4`
			);
	});

	it('links inline code that names a file, but not other code or code inside a link', async () => {
		stubT3();
		const screen = render(Harness, {
			content: 'Edit `src/http.ts:2`, not `user.name`; see [`b.ts`](/wt/t1/b.ts).'
		});
		const code = screen.getByRole('link', { name: 'src/http.ts:2' });
		await expect.element(code).toHaveAttribute('href', '/chat/c-1?file=src%2Fhttp.ts&line=2');
		expect(screen.container.querySelectorAll('a[data-coding-file]')).toHaveLength(2);
		expect(screen.container.querySelectorAll('a a')).toHaveLength(0);
		await code.click();
		await expect.element(screen.getByRole('dialog').getByText('const c = 3;')).toBeVisible();
	});

	it('leaves links alone outside coding chats and for web URLs', async () => {
		stubT3();
		const screen = render(Harness, {
			content: '[a](/wt/t1/a.ts) [site](https://example.com/a.ts)',
			enabled: false
		});
		await expect
			.element(screen.getByRole('link', { name: 'a' }))
			.toHaveAttribute('href', '/wt/t1/a.ts');
		expect(screen.container.querySelector('[data-coding-file]')).toBeNull();
	});
});

describe('media files', () => {
	it('plays a video from the raw route instead of reading it as text', async () => {
		const fetchMock = stubT3();
		const screen = render(Harness, { content: '[clip](/wt/t1/clip.mp4)' });
		await screen.getByRole('link', { name: 'clip' }).click();
		const dialog = screen.getByRole('dialog');
		await expect
			.element(dialog.getByRole('link', { name: 'Download the file' }))
			.toHaveAttribute(
				'href',
				'/api/coding/tasks/c-1/file/raw/clip.mp4?path=%2Fwt%2Ft1%2Fclip.mp4&download=1'
			);
		expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/file?'))).toBe(false);
	});

	it('says why a media file is missing', async () => {
		stubT3({ message: "This file isn't available on the coding machine." }, 404);
		const screen = render(Harness, { content: '[clip](/wt/t1/gone.mp4)' });
		await screen.getByRole('link', { name: 'clip' }).click();
		await expect
			.element(screen.getByText("This file isn't available on the coding machine."))
			.toBeVisible();
	});

	it("offers a download when the browser can't play the file", async () => {
		// The page itself can't reach the route, but the check finds the file.
		stubT3('x');
		const screen = render(Harness, { content: '[clip](/wt/t1/odd.mkv)' });
		await screen.getByRole('link', { name: 'clip' }).click();
		await expect.element(screen.getByText("This browser can't play this video")).toBeVisible();
		await expect
			.element(screen.getByRole('link', { name: /^Download(?! the)/ }))
			.toHaveAttribute('download', 'odd.mkv');
	});

	/** Opens a video whose source can't load here, without the viewer hearing about that. */
	async function openVideo() {
		stubT3('x');
		const screen = render(Harness, { content: '[clip](/wt/t1/clip.mp4)' });
		await screen.getByRole('link', { name: 'clip' }).click();
		await expect.poll(() => document.querySelector('video')).toBeTruthy();
		return { screen, video: document.querySelector('video')! };
	}
	const muffle = (event: Event) => event.stopImmediatePropagation();

	it.each([
		[390, 844],
		[736, 1035],
		[844, 390],
		[1280, 800],
		[2560, 1440]
	])('shows a whole portrait video without scrolling at %ix%i', async (width, height) => {
		await page.viewport(width, height);
		document.addEventListener('error', muffle, true);
		try {
			const { video } = await openVideo();
			// A real picture, so the player has a real size.
			const canvas = document.createElement('canvas');
			[canvas.width, canvas.height] = [1080, 1920];
			canvas.getContext('2d')!.fillRect(0, 0, 1080, 1920);
			video.srcObject = canvas.captureStream();
			await expect.poll(() => video.videoHeight).toBe(1920);
			const region = video.closest('[role="region"]')!;
			const dialog = video.closest('[role="dialog"]')!;
			await expect.poll(() => region.scrollHeight - region.clientHeight).toBe(0);
			// As large as the window allows.
			expect(video.clientHeight).toBeGreaterThan(height * 0.6);
			expect(dialog.clientHeight).toBeLessThanOrEqual(height);
		} finally {
			document.removeEventListener('error', muffle, true);
			await page.viewport(1280, 800);
		}
	});

	it('starts the next video at the volume last set', async () => {
		localStorage.removeItem('media-volume');
		document.addEventListener('error', muffle, true);
		try {
			const first = await openVideo();
			first.video.volume = 0.3;
			await expect.poll(() => localStorage.getItem('media-volume')).toContain('0.3');
			await first.screen.unmount();
			expect((await openVideo()).video.volume).toBeCloseTo(0.3);
		} finally {
			document.removeEventListener('error', muffle, true);
			localStorage.removeItem('media-volume');
		}
	});

	it('says a media file is empty, and looks again on Refresh', async () => {
		const fetchMock = vi.fn(
			async () => new Response(null, { status: 416, headers: { 'content-range': 'bytes */0' } })
		);
		vi.stubGlobal('fetch', fetchMock);
		const screen = render(Harness, { content: '[clip](/wt/t1/new.mp4)' });
		await screen.getByRole('link', { name: 'clip' }).click();
		await expect.element(screen.getByText('This file is empty')).toBeVisible();
		await screen.getByRole('button', { name: 'Reload the file' }).click();
		await expect.poll(() => fetchMock.mock.calls.length).toBe(2);
	});

	it('offers a download for other binary files', async () => {
		stubT3({ ...FILE, contents: '', binary: true });
		const screen = render(Harness, { content: '[zip](/wt/t1/build.zip)' });
		await screen.getByRole('link', { name: 'zip' }).click();
		await expect.element(screen.getByText('Binary file')).toBeVisible();
		await expect
			.element(screen.getByRole('link', { name: /^Download(?! the)/ }))
			.toHaveAttribute('download', 'build.zip');
	});
});

describe('file previews', () => {
	const file = (absolutePath: string, contents: string) => ({
		...FILE,
		absolutePath,
		workspacePath: absolutePath.replace('/wt/t1/', ''),
		contents,
		byteLength: contents.length
	});

	it('renders an HTML file sandboxed, with a full-screen link and a background switch', async () => {
		stubT3(file('/wt/t1/out/page.html', '<h1 style="color:#fff">Hi</h1>'));
		const screen = render(Harness, { content: '[page](/wt/t1/out/page.html)' });
		await screen.getByRole('link', { name: 'page' }).click();

		const dialog = screen.getByRole('dialog');
		await expect
			.element(dialog.getByRole('button', { name: 'Preview' }))
			.toHaveAttribute('aria-pressed', 'true');
		const frame = dialog.element().querySelector('iframe');
		expect(frame?.getAttribute('sandbox')).toBe('allow-scripts allow-forms allow-downloads');
		expect(frame?.getAttribute('src')).toMatch(
			/^\/api\/coding\/tasks\/c-1\/file\/html\?path=%2Fwt%2Ft1%2Fout%2Fpage\.html&scheme=(light|dark)$/
		);
		await expect
			.element(dialog.getByRole('link', { name: 'Open full screen in a new tab' }))
			.toHaveAttribute('target', '_blank');

		const toggle = dialog.getByRole('button', { name: /^View on (dark|light) background$/ });
		const before = frame?.getAttribute('src');
		await toggle.click();
		await expect
			.poll(() => dialog.element().querySelector('iframe')?.getAttribute('src'))
			.not.toBe(before);

		await dialog.getByRole('button', { name: 'Source' }).click();
		await expect.element(dialog.getByText('<h1 style="color:#fff">Hi</h1>')).toBeVisible();
	});

	it('offers no background switch for a page that picks its own colors', async () => {
		stubT3(file('/wt/t1/page.html', '<style>:root{color-scheme:dark}</style><p>Hi</p>'));
		const screen = render(Harness, { content: '[page](/wt/t1/page.html)' });
		await screen.getByRole('link', { name: 'page' }).click();

		const dialog = screen.getByRole('dialog');
		await expect.element(dialog.getByRole('button', { name: 'Preview' })).toBeVisible();
		expect(dialog.element().querySelector('iframe')).toBeTruthy();
		await expect.element(dialog.getByRole('button', { name: /^View on/ })).not.toBeInTheDocument();
	});

	it('renders Markdown, with its relative links opening in the viewer', async () => {
		stubT3(file('/wt/t1/docs/README.md', '# Setup\n\nSee [the guide](guide/start.md).'));
		const screen = render(Harness, { content: '[readme](/wt/t1/docs/README.md)' });
		await screen.getByRole('link', { name: 'readme' }).click();

		const dialog = screen.getByRole('dialog');
		await expect.element(dialog.getByRole('heading', { name: 'Setup' })).toBeVisible();
		await expect
			.element(dialog.getByRole('link', { name: 'the guide' }))
			.toHaveAttribute('href', '/chat/c-1?file=%2Fwt%2Ft1%2Fdocs%2Fguide%2Fstart.md');
		expect(dialog.element().querySelector('iframe')).toBeNull();
	});
});

describe('file preview keyboard', () => {
	it('still closes with Escape once an HTML preview has loaded', async () => {
		stubT3({
			...FILE,
			absolutePath: '/wt/t1/page.html',
			workspacePath: 'page.html',
			contents: '<p>Hi</p>'
		});
		const screen = render(Harness, { content: '[page](/wt/t1/page.html)' });
		await screen.getByRole('link', { name: 'page' }).click();
		const dialog = screen.getByRole('dialog');
		await expect.element(dialog.getByText('Rendering page…')).not.toBeInTheDocument();
		expect(document.activeElement?.tagName).not.toBe('IFRAME');
		document.activeElement?.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
		);
		await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
	});
});
