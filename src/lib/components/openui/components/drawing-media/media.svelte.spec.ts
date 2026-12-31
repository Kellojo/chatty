import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import type { ElementNode } from '@openuidev/lang-core';
import TestHost from './test-host.svelte';
import HtmlView from './html-view.svelte';
import Image from './image.svelte';
import YouTube from './youtube.svelte';
import { TrustedImageHosts } from '$lib/state/trusted-image-hosts.svelte.js';
import { HTML_VIEW_MESSAGE, htmlViewCsp, sanitizeHtml } from './html-view.js';
import '../../../../../routes/layout.css';

const el = (typeName: string, props: Record<string, unknown>): ElementNode => ({
	type: 'element',
	typeName,
	props,
	partial: false,
	hasDynamicProps: false
});

const fetched = (part: string) =>
	performance.getEntriesByType('resource').some((entry) => entry.name.includes(part));

/** Waits for a message of the HtmlView protocol from `frame` matching `pick`. */
function nextMessage<T>(
	frame: () => HTMLIFrameElement | null,
	pick: (data: Record<string, unknown>) => T | undefined,
	timeout = 3000
): Promise<T | undefined> {
	return new Promise((resolve) => {
		const timer = setTimeout(() => done(undefined), timeout);
		function done(value: T | undefined) {
			clearTimeout(timer);
			window.removeEventListener('message', onMessage);
			resolve(value);
		}
		function onMessage(event: MessageEvent) {
			if (event.source !== frame()?.contentWindow) return;
			const data = event.data as Record<string, unknown> | null;
			if (data?.type !== HTML_VIEW_MESSAGE) return;
			const value = pick(data);
			if (value !== undefined) done(value);
		}
		window.addEventListener('message', onMessage);
	});
}

/** Every src an <img> in the document gets from now on, even one that is gone again. */
function watchImageSources(): Set<string> {
	const seen = new Set<string>();
	const note = (node: Node) => {
		if (node instanceof HTMLImageElement) seen.add(node.getAttribute('src') ?? '');
		if (node instanceof Element) node.querySelectorAll('img').forEach(note);
	};
	new MutationObserver((records) => {
		for (const r of records) {
			if (r.type === 'attributes') note(r.target);
			r.addedNodes.forEach(note);
		}
	}).observe(document.body, {
		subtree: true,
		childList: true,
		attributes: true,
		attributeFilter: ['src']
	});
	return seen;
}

describe('OpenUI HtmlView', () => {
	it('shows the HTML in a sandboxed frame without same-origin, under a no-network CSP', async () => {
		const screen = render(TestHost, {
			component: HtmlView,
			node: el('HtmlView', {
				html: '<p>Hello <b>there</b></p><script>parent.postMessage("pwned","*")</script><img src="x" onerror="alert(1)"><meta http-equiv="refresh" content="0;url=https://evil.example/">',
				title: 'Greeting'
			})
		});
		const frame = screen.getByTitle('Greeting');
		await expect.element(frame).toBeInTheDocument();
		const iframe = frame.element() as HTMLIFrameElement;
		expect(iframe.getAttribute('sandbox')).toBe('allow-scripts');
		expect(iframe.sandbox.contains('allow-same-origin')).toBe(false);
		expect(iframe.hasAttribute('src')).toBe(false);
		const doc = iframe.srcdoc;
		expect(doc).toContain(
			`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-`
		);
		expect(doc).toContain('<p>Hello <b>there</b></p>');
		// One script only: the frame's own nonce-carrying height reporter.
		expect(doc.match(/<script/g)).toHaveLength(1);
		expect(doc).not.toMatch(/pwned|onerror|refresh|evil/);
	});

	it('fits its height to the content and takes the theme', async () => {
		const screen = render(TestHost, {
			component: HtmlView,
			node: el('HtmlView', { html: '<div style="height:300px">Tall</div>', title: 'Tall' })
		});
		// The frame mounts once the embedded app font has loaded.
		await expect.element(screen.getByTitle('Tall')).toBeInTheDocument();
		const iframe = screen.getByTitle('Tall').element() as HTMLIFrameElement;
		// The frame gets the content's full height plus the body's 12px padding;
		// the 1px border goes around it.
		await expect.poll(() => iframe.getBoundingClientRect().height, { timeout: 3000 }).toBe(324);
		expect(iframe.parentElement!.getBoundingClientRect().height).toBe(326);
		expect(iframe.srcdoc).toMatch(/--foreground:\s*oklch/);
		expect(iframe.srcdoc).toContain('color-scheme" content="light"');
		expect(iframe.srcdoc).toMatch(/@font-face\{font-family:'Inter Variable';[^}]*url\(data:/);
	});

	it('keeps a fixed height when one is given, and waits while the program streams', async () => {
		const screen = render(TestHost, {
			component: HtmlView,
			node: el('HtmlView', { html: '<p>Hi</p>', height: 120, title: 'Fixed' }),
			streaming: true
		});
		await expect.element(screen.getByRole('status')).toHaveTextContent('Preparing Fixed');
		expect(screen.container.querySelector('iframe')).toBeNull();
		expect(
			(screen.container.querySelector('[data-openui-html-view]') as HTMLElement).style.height
		).toBe('122px');
	});

	it('blocks every load and every script but its own under that CSP', async () => {
		// The CSP alone, without the sanitizer: a frame holding scripts and loads it would strip.
		const nonce = 'testnonce123';
		const type = JSON.stringify(HTML_VIEW_MESSAGE);
		const iframe = document.createElement('iframe');
		iframe.setAttribute('sandbox', 'allow-scripts');
		iframe.srcdoc = [
			`<meta http-equiv="Content-Security-Policy" content="${htmlViewCsp(nonce)}">`,
			`<script nonce="${nonce}">addEventListener("securitypolicyviolation",function(e){parent.postMessage({type:${type},blocked:e.effectiveDirective+" "+e.blockedURI},"*")})</script>`,
			`<img src="${location.origin}/pwa-192x192.png?htmlview">`,
			`<script>parent.postMessage({type:${type},ran:true},"*")</script>`,
			`<script nonce="wrong">parent.postMessage({type:${type},ran:true},"*")</script>`
		].join('');
		const blocked = nextMessage(
			() => iframe,
			(d) =>
				typeof d.blocked === 'string' && d.blocked.startsWith('img-src') ? d.blocked : undefined
		);
		const ran = nextMessage(
			() => iframe,
			(d) => d.ran,
			1500
		);
		document.body.append(iframe);
		try {
			expect(await blocked).toContain('/pwa-192x192.png?htmlview');
			expect(await ran).toBeUndefined();
			expect(fetched('?htmlview')).toBe(false);
		} finally {
			iframe.remove();
		}
	});

	it('strips scripts, frames, handlers and script URLs from the HTML', () => {
		const clean = sanitizeHtml(
			`<head><style>p{color:red}</style><base href="https://evil.example/"><link rel="stylesheet" href="https://evil.example/x.css"></head>
			<p onclick="x()" style="font-weight:bold">ok</p><a href="javascript:alert(1)">a</a><a href="https://example.com" ping="https://evil.example/">b</a>
			<iframe src="https://evil.example/"></iframe><object data="x"></object><embed src="x"><form action="https://evil.example/"><button formaction="https://evil.example/">go</button></form>
			<svg><foreignObject><div>f</div></foreignObject><a href="javascript:alert(1)"><circle r="1"/></a><script>alert(1)</script></svg><noscript><img src=x></noscript><template><script>1</script></template><p>unclosed <b>bold`
		);
		expect(clean).toContain('<style>p{color:red}</style>');
		expect(clean).toContain('<p style="font-weight:bold">ok</p>');
		expect(clean).toContain('<a href="https://example.com">b</a>');
		expect(clean).toContain('<p>unclosed <b>bold</b></p>');
		expect(clean).not.toMatch(
			/<script|<iframe|<object|<embed|<base|<link|<noscript|<template|foreignObject|javascript:|onclick|ping=|action=|evil/i
		);
	});
});

describe('OpenUI Image', () => {
	const remote = `${location.origin}/pwa-192x192.png?openui-image`;
	const proxy = (src: string) => `/api/image?url=${encodeURIComponent(src)}`;

	/** Answers the request a click sends (the test server has no image proxy); returns the URLs asked for. */
	function answerImageRequests(status: number): unknown[] {
		const asked: unknown[] = [];
		vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
			expect([String(input), init?.method]).toEqual(['/api/image', 'POST']);
			asked.push(JSON.parse(String(init?.body)).url);
			return new Response(null, { status });
		});
		return asked;
	}
	afterEach(() => vi.restoreAllMocks());

	it('loads a remote image through the proxy, only after a click on its placeholder', async () => {
		const asked = answerImageRequests(204);
		const seen = watchImageSources();
		const screen = render(TestHost, {
			component: Image,
			node: el('Image', { src: remote, alt: 'App icon' })
		});
		const load = screen.getByRole('button', {
			name: `Load image App icon from ${location.hostname}`
		});
		await expect.element(load).toBeInTheDocument();
		expect(screen.container.querySelector('img')).toBeNull();
		await new Promise((r) => setTimeout(r, 100));
		expect(asked).toEqual([]);

		await load.click();
		await expect.poll(() => [...seen]).toEqual([proxy(remote)]);
		expect(asked).toEqual([remote]);
	});

	it('says so when the server refuses a clicked image', async () => {
		answerImageRequests(400);
		const screen = render(TestHost, {
			component: Image,
			node: el('Image', { src: remote, alt: 'App icon' })
		});
		await screen.getByRole('button', { name: /Load image App icon/ }).click();
		await expect.element(screen.getByText('Image not available: App icon')).toBeInTheDocument();
	});

	it('shows a workspace file from the chat’s workspace route, without a click', async () => {
		const seen = watchImageSources();
		const screen = render(TestHost, {
			component: Image,
			node: el('Image', { src: './downloads/cannelloni spinat.jpg', alt: 'Cannelloni' }),
			conversationId: 'conv-1'
		});
		// The test server has no such file: what matters is where the <img> asked for it.
		await expect
			.poll(() => [...seen])
			.toEqual(['/api/chat/conv-1/workspace-files/downloads/cannelloni%20spinat.jpg']);
		expect(screen.container.querySelector('[data-openui-image]')).not.toBeNull();
	});

	it('has no workspace to load a relative path from outside a chat', async () => {
		const screen = render(TestHost, {
			component: Image,
			node: el('Image', { src: 'photo.jpg', alt: 'Photo' })
		});
		await expect.element(screen.getByText('Image not available: Photo')).toBeInTheDocument();
		expect(screen.container.querySelector('img')).toBeNull();
	});

	it('loads an image from the reply’s tool results through the proxy, without a click', async () => {
		const src = `${location.origin}/pwa-192x192.png?openui-auto`;
		const toolResults = {
			parts: [
				{
					type: 'dynamic-tool',
					toolName: 'fetch',
					state: 'output-available',
					output: { content: [{ type: 'text', text: `![Icon](${src})` }] }
				}
			]
		};
		const seen = watchImageSources();
		const screen = render(TestHost, {
			component: Image,
			node: el('Image', { src, alt: 'Auto icon' }),
			toolResults
		});
		const proxied = `/api/image?url=${encodeURIComponent(src)}`;
		const img = () => screen.container.querySelector<HTMLImageElement>('img');
		await expect.poll(() => seen.has(proxied)).toBe(true);
		expect(seen.has(src)).toBe(false);
		// When the proxy refuses (a URL it has no record of), the click-to-load placeholder is
		// back, and a click asks the proxy again.
		// (The test server has no proxy; fail the request now if it hasn't failed yet.)
		if (img()?.getAttribute('src') === proxied) img()!.dispatchEvent(new Event('error'));
		const load = screen.getByRole('button', {
			name: `Load image Auto icon from ${location.hostname}`
		});
		await expect.element(load).toBeInTheDocument();
		const asked = answerImageRequests(204);
		seen.clear();
		await load.click();
		await expect.poll(() => [...seen]).toEqual([proxied]);
		expect(asked).toEqual([src]);
	});

	it('stays click-to-load when the URL is not in the reply’s tool results', async () => {
		const src = `${location.origin}/pwa-192x192.png?openui-not-tool`;
		const toolResults = {
			parts: [
				{
					type: 'dynamic-tool',
					toolName: 'fetch',
					state: 'output-available',
					output: { content: [{ type: 'text', text: 'no images here' }] }
				}
			]
		};
		const screen = render(TestHost, {
			component: Image,
			node: el('Image', { src, alt: 'Other' }),
			toolResults
		});
		await expect
			.element(screen.getByRole('button', { name: `Load image Other from ${location.hostname}` }))
			.toBeInTheDocument();
		expect(screen.container.querySelector('img')).toBeNull();
		await new Promise((r) => setTimeout(r, 100));
		expect(fetched('openui-not-tool')).toBe(false);
	});

	it('shows an inline data: image straight away', async () => {
		const src =
			'data:image/svg+xml;base64,' +
			btoa(
				'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>'
			);
		const screen = render(TestHost, { component: Image, node: el('Image', { src, alt: 'Dot' }) });
		await expect.element(screen.getByRole('img', { name: 'Dot' })).toHaveAttribute('src', src);
	});

	it('makes a round image square unless a ratio is given, and labels it without gaps', async () => {
		const screen = render(TestHost, {
			component: Image,
			node: el('Image', { src: remote, alt: '', radius: 'full' })
		});
		const load = screen.getByRole('button', { name: `Load image from ${location.hostname}` });
		await expect.element(load).toBeInTheDocument();
		const figure = screen.container.querySelector('[data-openui-image]') as HTMLElement;
		expect(figure.style.aspectRatio).toBe('1 / 1');
		expect(load.element().getAttribute('aria-label')).not.toMatch(/\s{2}/);
	});

	it('shows a bitmap smaller than its frame at its own size instead of stretching it', async () => {
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = 192;
		const screen = render(TestHost, {
			component: Image,
			node: el('Image', { src: canvas.toDataURL('image/png'), alt: 'Small icon' })
		});
		const img = screen.getByRole('img', { name: 'Small icon' });
		await expect.poll(() => (img.element() as HTMLImageElement).naturalWidth).toBe(192);
		const figure = screen.container.querySelector('[data-openui-image]') as HTMLElement;
		await expect.poll(() => figure.getBoundingClientRect().width).toBe(192);
		expect(figure.getBoundingClientRect().height).toBe(192);
	});

	it('trusts a host from the placeholder, then loads its images through the proxy', async () => {
		const src = `${location.origin}/pwa-192x192.png?openui-trust`;
		const hosts = new TrustedImageHosts([]);
		const puts: unknown[] = [];
		const realFetch = globalThis.fetch;
		globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
			if (String(input) !== '/api/user/settings') return realFetch(input, init);
			puts.push(JSON.parse(String(init?.body)));
			return new Response('{}');
		}) as typeof fetch;
		try {
			const seen = watchImageSources();
			const screen = render(TestHost, {
				component: Image,
				node: el('Image', { src, alt: 'Shirt' }),
				trustedHosts: hosts
			});
			await screen.getByRole('button', { name: 'Always load from this site' }).click();
			await expect.poll(() => seen.has(`/api/image?url=${encodeURIComponent(src)}`)).toBe(true);
			expect(hosts.hosts).toEqual([location.hostname]);
			expect(puts).toEqual([{ trustedImageHosts: [location.hostname] }]);
			expect(seen.has(src)).toBe(false);
		} finally {
			globalThis.fetch = realFetch;
		}
	});

	it('shows nothing it may not load', async () => {
		for (const src of [
			'javascript:alert(1)',
			'/api/files/1',
			'ftp://example.com/x.png',
			'https://user:pass@evil.example/x.png',
			'data:text/html,<script>alert(1)</script>'
		]) {
			const screen = render(TestHost, { component: Image, node: el('Image', { src, alt: 'Bad' }) });
			await expect.element(screen.getByText('Image not available: Bad')).toBeInTheDocument();
			expect(screen.container.querySelector('img, button')).toBeNull();
			screen.unmount();
		}
	});
});

describe('OpenUI YouTube', () => {
	it('loads nothing until played, then embeds from youtube-nocookie.com', async () => {
		const opened: string[] = [];
		const screen = render(TestHost, {
			component: YouTube,
			node: el('YouTube', {
				video: 'https://www.youtube.com/watch?v=jNQXAC9IVRw&t=1m5s',
				title: 'Me at the zoo'
			}),
			opened
		});
		const play = screen.getByRole('button', { name: /Play Me at the zoo/ });
		await expect.element(play).toBeInTheDocument();
		expect(screen.container.querySelector('iframe, img')).toBeNull();
		expect(fetched('youtube-nocookie.com') || fetched('ytimg.com')).toBe(false);

		await screen.getByRole('button', { name: 'Open on YouTube' }).click();
		expect(opened).toEqual(['https://www.youtube.com/watch?v=jNQXAC9IVRw&t=65s']);

		await play.click();
		const iframe = screen.getByTitle('Me at the zoo');
		await expect
			.element(iframe)
			.toHaveAttribute(
				'src',
				'https://www.youtube-nocookie.com/embed/jNQXAC9IVRw?autoplay=1&rel=0&start=65'
			);
		screen.unmount(); // don't keep loading the player
	});

	it('renders nothing for anything but a YouTube video', async () => {
		for (const video of [
			'javascript:alert(1)',
			'https://evil.example/watch?v=jNQXAC9IVRw',
			'https://youtube.com.evil.example/watch?v=jNQXAC9IVRw',
			'https://www.youtube.com/watch?v=short',
			'jNQXAC9IVRw"><script>',
			'not a video'
		]) {
			const screen = render(TestHost, { component: YouTube, node: el('YouTube', { video }) });
			expect(screen.container.querySelector('[data-openui-youtube]'), video).toBeNull();
			screen.unmount();
		}
	});
});
