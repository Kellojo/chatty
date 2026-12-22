// Server side of lazy-markdown.svelte. Everything here is behind `import.meta.env.SSR`,
// which the client build replaces with `false` and drops.
import type { MarkdownProps } from './markdown-engine.svelte.js';

type RenderMarkdown = (
	props: MarkdownProps,
	options: { context: Map<unknown, unknown>; idPrefix: string }
) => string;

let render: RenderMarkdown | null = null;

if (import.meta.env.SSR) {
	const [{ render: renderComponent }, { default: Markdown }] = await Promise.all([
		import('svelte/server'),
		import('./markdown.svelte')
	]);
	render = (props, options) => renderComponent(Markdown, { props, ...options }).body;
}

/** The message as HTML, ready to be hydrated on its own; empty in the browser. */
export const renderMarkdown: RenderMarkdown = (props, options) => render?.(props, options) ?? '';
