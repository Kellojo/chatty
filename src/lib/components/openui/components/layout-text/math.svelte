<script lang="ts">
	import type { OpenUIComponentProps } from '../../context.js';
	import { str } from '../values.js';

	let { props }: OpenUIComponentProps<{ tex?: unknown; inline?: unknown }> = $props();

	const tex = $derived(str(props.tex) ?? '');
	const inline = $derived(props.inline === true);

	// KaTeX and its stylesheet load with the first formula, not with every chat.
	// Without the sheet KaTeX's markup shows each formula twice, so it waits for both.
	const katex = Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(
		([m]) => m.default
	);
	let html = $state<string | null>(null);

	$effect(() => {
		const source = tex;
		const displayMode = !inline;
		let active = true;
		void katex.then((k) => {
			if (!active) return;
			// No `trust`: \href, \includegraphics and the like stay disabled.
			html = k.renderToString(source, {
				displayMode,
				throwOnError: false,
				trust: false,
				strict: 'ignore',
				maxSize: 50,
				maxExpand: 500,
				output: 'htmlAndMathml'
			});
		});
		return () => {
			active = false;
		};
	});
</script>

{#if inline}
	<span data-openui-math class="inline-block max-w-full overflow-x-auto align-middle">
		{#if html}
			<!-- eslint-disable-next-line svelte/no-at-html-tags -- KaTeX output, untrusted commands disabled -->
			{@html html}
		{:else}
			<code class="font-mono text-[0.9em] text-muted-foreground">{tex}</code>
		{/if}
	</span>
{:else}
	<!-- A display formula a step larger than the text around it, so its fractions stay legible.
	     KaTeX's own 1em display margins (unlayered, hence the !) are dropped: the layout's gap already spaces it. -->
	<div
		data-openui-math
		class="max-w-full min-w-0 overflow-x-auto overflow-y-hidden py-1 text-[1.1em] [&_.katex-display]:my-0!"
	>
		{#if html}
			<!-- eslint-disable-next-line svelte/no-at-html-tags -- KaTeX output, untrusted commands disabled -->
			{@html html}
		{:else}
			<code class="block text-center font-mono text-sm text-muted-foreground">{tex}</code>
		{/if}
	</div>
{/if}
