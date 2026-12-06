<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/check';
	import { SvelteSet } from 'svelte/reactivity';
	import type { OpenUIComponentProps } from '../context.js';
	import { arr, str } from './values.js';

	let { props }: OpenUIComponentProps<{ items?: unknown; title?: unknown }> = $props();

	const id = $props.id();
	const title = $derived(str(props.title));

	/** An item's text: a string, or the `text`/`title` of an object a model wrote anyway. */
	const textOf = (item: unknown): string | undefined => {
		if (item && typeof item === 'object') {
			const o = item as Record<string, unknown>;
			return str(o.text) ?? str(o.title);
		}
		return str(item);
	};

	/**
	 * Each item with a key from its text (and which repeat of that text it is), so ticks
	 * follow the item while it streams in, rather than its position.
	 */
	const items = $derived.by(() => {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a scratch counter, rebuilt each run
		const seen = new Map<string, number>();
		return arr(props.items).flatMap((item) => {
			const text = textOf(item)?.trim();
			if (!text) return [];
			const n = seen.get(text) ?? 0;
			seen.set(text, n + 1);
			return [{ text, key: `${n}:${text}` }];
		});
	});

	// Local for now: ticks last as long as the message is on screen.
	const ticked = new SvelteSet<string>();
	const done = $derived(items.filter((item) => ticked.has(item.key)).length);

	function toggle(key: string, checked: boolean) {
		if (checked) ticked.add(key);
		else ticked.delete(key);
	}
</script>

<!-- Its own bordered surface on its own, as a List; inside a Card the card is the surface. -->
<section
	data-openui-checklist
	aria-labelledby={title ? `${id}-title` : undefined}
	aria-label={title ? undefined : 'Checklist'}
	class="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border/60 bg-card text-sm in-data-openui-card:rounded-none in-data-openui-card:border-0 in-data-openui-card:bg-transparent"
>
	<header
		class="flex min-w-0 items-baseline justify-between gap-3 border-b border-border/60 px-4 py-2.5 in-data-openui-card:px-0 in-data-openui-card:pt-0"
	>
		{#if title}
			<h3 id="{id}-title" class="min-w-0 leading-5 font-semibold text-pretty wrap-break-word">
				{title}
			</h3>
		{/if}
		<span
			class="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums"
			aria-label="{done} of {items.length} done"
			data-checklist-count>{done}/{items.length}</span
		>
	</header>
	<ul class="flex min-w-0 flex-col divide-y divide-border/60">
		{#each items as item (item.key)}
			{@const checked = ticked.has(item.key)}
			<li class="min-w-0">
				<!-- The whole row (button height) is the hit area. -->
				<label
					class="flex min-h-9 cursor-pointer items-start gap-2.5 px-4 py-2 in-data-openui-card:px-0 in-data-openui-card:last:pb-0 pointer-coarse:min-h-10"
				>
					<span class="grid h-5 shrink-0 place-items-center">
						<input
							type="checkbox"
							class="peer col-start-1 row-start-1 size-4 cursor-pointer appearance-none rounded-[5px] border border-foreground/55 bg-background transition-[box-shadow,background-color,border-color] outline-none checked:border-primary checked:bg-primary hover:border-foreground/75 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 dark:bg-input/30 dark:checked:bg-primary"
							{checked}
							onchange={(e) => toggle(item.key, e.currentTarget.checked)}
						/>
						<CheckIcon
							aria-hidden="true"
							strokeWidth={3}
							class="pointer-events-none col-start-1 row-start-1 size-3 text-primary-foreground opacity-0 peer-checked:opacity-100"
						/>
					</span>
					<span
						class={[
							'min-w-0 leading-5 wrap-break-word transition-colors',
							checked ? 'text-muted-foreground line-through' : 'text-foreground'
						]}>{item.text}</span
					>
				</label>
			</li>
		{/each}
	</ul>
</section>
