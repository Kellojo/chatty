<script lang="ts">
	import type { OpenUIComponentProps } from '../context.js';
	import { arr, str } from './values.js';

	let { props }: OpenUIComponentProps<{ columns?: unknown; rows?: unknown }> = $props();

	const columns = $derived(arr(props.columns).map((c) => str(c) ?? ''));
	const rows = $derived(arr(props.rows).map((r) => arr(r)));

	// A figure written as text: "18,240", "€1.24M", "42.1%", "-0.4 pts".
	const NUMERIC_TEXT = /^[+\-−]?\s?[€$£¥₹]?\s?\d[\d.,\s]*(?:[kKMBT]|bn)?\s?(?:%|[€$£¥₹]|pts?)?$/;
	const isFigure = (v: unknown) =>
		(typeof v === 'number' && Number.isFinite(v)) ||
		(typeof v === 'string' && NUMERIC_TEXT.test(v.trim()));
	const isBlank = (v: unknown) => v == null || (typeof v === 'string' && /^\s*[-–—]?\s*$/.test(v));

	// Columns of figures (numbers, amounts, percentages) line up on the right; blank cells don't count.
	const numeric = $derived(
		columns.map((_, c) => {
			const cells = rows.map((r) => r[c]).filter((v) => !isBlank(v));
			return cells.length > 0 && cells.every(isFigure);
		})
	);
	const fmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
	const cell = (v: unknown) =>
		typeof v === 'number' && Number.isFinite(v) ? fmt.format(v) : (str(v) ?? '');
</script>

<!-- Inside a Card it is a section of the card, not a card in a card: no frame, a plain
     header rule instead of the tinted strip, and the columns line up with the card's text. -->
<div
	class="@container min-w-0 overflow-hidden rounded-2xl border border-border/60 bg-card in-data-openui-card:rounded-none in-data-openui-card:border-0 in-data-openui-card:bg-transparent"
>
	<!-- Tighter cells on a narrow container, so three or four short columns fit; a wider table
	     scrolls sideways, edge shadows show there is more, and it takes focus so keys scroll it. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div
		class="openui-table-scroll max-w-full overflow-x-auto outline-none focus-visible:ring-3 focus-visible:ring-ring/30 focus-visible:ring-inset"
		role="region"
		aria-label={columns.length > 0 ? `Table: ${columns.join(', ')}` : 'Table'}
		tabindex="0"
	>
		<table class="w-full min-w-full border-collapse text-sm">
			{#if columns.length > 0}
				<thead
					class="bg-muted/40 in-data-openui-card:bg-transparent dark:bg-foreground/5 in-data-openui-card:dark:bg-transparent"
				>
					<tr class="border-b border-border/60">
						{#each columns as column, c (c)}
							<th
								scope="col"
								class="px-1.5 py-2.5 align-bottom font-semibold text-foreground first:pl-3 last:pr-3 in-data-openui-card:first:pl-0 in-data-openui-card:last:pr-0 @md:px-3 @md:whitespace-nowrap @md:first:pl-4 @md:last:pr-4 {numeric[
									c
								]
									? 'text-right'
									: 'text-left'}">{column}</th
							>
						{/each}
					</tr>
				</thead>
			{/if}
			<tbody>
				{#each rows as row, r (r)}
					<tr class="border-b border-border/60 last:border-b-0 hover:bg-muted/30">
						{#each row as value, c (c)}
							<!-- The first column names the row, so it stays on one line; prose columns get room before wrapping. -->
							<td
								class="px-1.5 py-2.5 align-top leading-6 text-foreground first:pl-3 last:pr-3 in-data-openui-card:first:pl-0 in-data-openui-card:last:pr-0 @md:px-3 @md:first:pl-4 @md:last:pr-4 {numeric[
									c
								]
									? 'text-right whitespace-nowrap tabular-nums'
									: c === 0
										? 'font-medium whitespace-nowrap'
										: 'min-w-12 wrap-break-word @md:min-w-28'}">{cell(value)}</td
							>
						{/each}
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
</div>

<style>
	/* Scroll shadows: covers that scroll with the content hide shadows pinned to the edges,
	   so a shadow shows only on a side with more to scroll to. */
	.openui-table-scroll {
		--cover: var(--card);
		background:
			linear-gradient(to right, var(--cover) 30%, transparent) left / 2.5rem 100% no-repeat local,
			linear-gradient(to left, var(--cover) 30%, transparent) right / 2.5rem 100% no-repeat local,
			radial-gradient(
					farthest-side at 0 50%,
					color-mix(in oklab, var(--foreground) 32%, transparent),
					transparent
				)
				left / 1rem 100% no-repeat scroll,
			radial-gradient(
					farthest-side at 100% 50%,
					color-mix(in oklab, var(--foreground) 32%, transparent),
					transparent
				)
				right / 1rem 100% no-repeat scroll,
			var(--cover);
	}
</style>
