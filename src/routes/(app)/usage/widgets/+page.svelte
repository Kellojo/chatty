<script lang="ts">
	import LayoutDashboardIcon from '@lucide/svelte/icons/layout-dashboard';
	import AnimatedNumber from '$lib/components/app/AnimatedNumber.svelte';
	import EmptyState from '$lib/components/app/EmptyState.svelte';
	import * as Card from '$lib/components/ui/card/index.js';
	import { formatAge, formatCount } from '$lib/formats.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const tiles = $derived([
		{
			label: 'Replies with UI',
			value: data.replies,
			caption: 'replies with an OpenUI component'
		},
		{
			label: 'Components',
			value: data.totals.components,
			caption: 'different ones rendered'
		},
		{ label: 'Calls', value: data.totals.uses, caption: 'component calls rendered' },
		{ label: 'Errors', value: data.totals.errors, caption: 'calls the parser flagged' }
	]);

	/** Bars compare every row with the most used component, across groups. */
	const maxReplies = $derived(
		Math.max(1, ...data.groups.flatMap((g) => g.rows.map((r) => r.messages)))
	);
	const shown = $derived(data.groups.filter((g) => g.rows.length > 0 || g.unused.length > 0));
</script>

<div class="flex flex-col gap-6">
	{#if data.replies === 0 && data.totals.errors === 0}
		<Card.Root class="rounded-2xl border-border/40">
			<EmptyState
				icon={LayoutDashboardIcon}
				title="No interactive UI {data.rangeLabel}"
				description="Chatty counts the OpenUI components (weather, charts, maps, …) in each saved reply. They show up here once the model uses some."
			/>
		</Card.Root>
	{:else}
		<div class="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-4">
			{#each tiles as tile (tile.label)}
				<Card.Root class="rounded-2xl border-border/40 py-4 sm:py-6">
					<Card.Content class="flex flex-col gap-1 px-4 sm:px-6">
						<span class="text-xs text-muted-foreground sm:text-sm">{tile.label}</span>
						<span class="text-2xl font-semibold whitespace-nowrap tabular-nums sm:text-3xl">
							<AnimatedNumber value={tile.value} format="count" />
						</span>
						<span class="text-xs text-muted-foreground"
							>{tile.caption}<span class="hidden sm:inline">, {data.rangeLabel}</span></span
						>
					</Card.Content>
				</Card.Root>
			{/each}
		</div>

		{#each shown as group (group.name)}
			<section aria-label={group.name}>
				<Card.Root class="gap-2 rounded-2xl border-border/40">
					<Card.Header>
						<Card.Title class="text-sm font-medium">{group.name}</Card.Title>
					</Card.Header>
					<Card.Content class="flex flex-col gap-3">
						{#if group.rows.length > 0}
							<div class="-mx-2 overflow-x-auto">
								<table class="w-full min-w-[28rem] text-sm">
									<thead>
										<tr class="text-left text-xs text-muted-foreground">
											<th class="px-2 py-1.5 font-normal">Component</th>
											<th class="px-2 py-1.5 font-normal">Replies</th>
											<th class="px-2 py-1.5 text-right font-normal">Calls</th>
											<th class="px-2 py-1.5 text-right font-normal">Errors</th>
											<th class="px-2 py-1.5 text-right font-normal">Last used</th>
										</tr>
									</thead>
									<tbody>
										{#each group.rows as row (row.component)}
											<tr class="border-t border-border/40">
												<td class="px-2 py-2 font-mono text-xs">
													{row.component}
													{#if row.reach === 'extra'}
														<span
															class="ml-1 font-sans text-muted-foreground"
															title="Taught by the interactive-ui-extras skill, not the system prompt"
															>extra</span
														>
													{/if}
												</td>
												<td class="w-1/2 px-2 py-2">
													<div class="flex items-center gap-2">
														<div class="h-2 flex-1 overflow-hidden rounded-full bg-muted">
															<div
																class="h-full rounded-full bg-foreground/60"
																style:width="{(row.messages / maxReplies) * 100}%"
															></div>
														</div>
														<span class="w-10 text-right tabular-nums"
															>{formatCount(row.messages)}</span
														>
													</div>
												</td>
												<td class="px-2 py-2 text-right tabular-nums">{formatCount(row.uses)}</td>
												<td
													class="px-2 py-2 text-right tabular-nums {row.errors > 0
														? 'text-destructive'
														: 'text-muted-foreground'}">{formatCount(row.errors)}</td
												>
												<td class="px-2 py-2 text-right text-muted-foreground tabular-nums"
													>{formatAge(data.now - row.lastUsedAt)}</td
												>
											</tr>
										{/each}
									</tbody>
								</table>
							</div>
						{/if}
						{#if group.unused.length > 0}
							<p class="text-xs text-muted-foreground">
								<span class="text-foreground/80">Not used:</span>
								{group.unused.join(', ')}
							</p>
						{/if}
					</Card.Content>
				</Card.Root>
			</section>
		{/each}

		<div class="flex flex-col gap-1.5 text-xs text-muted-foreground">
			<h2 class="font-medium text-foreground/80">How this is counted</h2>
			<ul class="flex list-disc flex-col gap-1 pl-4">
				<li>
					Each assistant reply's ```openui fences are parsed once when the reply is saved, the way
					the chat renders them. Re-opening a chat doesn't count again; a retried or edited reply
					replaces its counts, and deleted replies drop out.
				</li>
				<li>
					Replies counts replies using a component at least once; Calls counts every call that
					renders. Errors are calls the parser dropped or flagged (missing or mistyped arguments,
					components that don't exist). Errors while the UI runs in the browser aren't included.
				</li>
			</ul>
		</div>
	{/if}
</div>
