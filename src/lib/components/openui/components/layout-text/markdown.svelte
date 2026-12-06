<script lang="ts">
	import Markdown from '$lib/components/ai/markdown/markdown.svelte';
	import type { OpenUIComponentProps } from '../../context.js';
	import { str } from '../values.js';
	import { inertOpenUIFences } from './markdown-source.js';

	let { props }: OpenUIComponentProps<{ text?: unknown }> = $props();

	const content = $derived(inertOpenUIFences(str(props.text) ?? ''));
</script>

<!-- The chat's own markdown: same typography, code blocks, tables, math and link safety.
     Headings stay small (16 / 15 / 14px semibold), so a "## v2.4" never outranks the Title or Card title above it.
     A table here is part of the content, so it drops the chat's table header strip (copy / download / expand). -->
<div
	data-openui-markdown
	class="min-w-0 in-data-openui-card:text-sm [&_:is(h1,h2,h3,h4)]:mt-5 [&_:is(h1,h2,h3,h4)]:mb-2 [&_:is(h1,h2,h3,h4)]:font-semibold [&_:is(h1,h2,h3,h4):first-child]:mt-0 [&_[data-streamdown=table-toolbar]]:hidden [&_[data-streamdown=table-wrapper]]:my-3 [&_h1]:text-base [&_h1]:leading-snug [&_h1]:tracking-tight [&_h2]:text-[0.9375rem] [&_h2]:leading-snug [&_h3]:text-sm [&_h4]:text-sm in-data-openui-card:[&_li]:leading-6 in-data-openui-card:[&_p]:my-2 in-data-openui-card:[&_p]:leading-6"
>
	<Markdown {content} streaming={false} />
</div>
