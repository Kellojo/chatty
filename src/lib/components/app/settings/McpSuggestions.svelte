<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/check';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import {
		FEATURED_MCP_SUGGESTIONS,
		MCP_SUGGESTION_COUNT,
		searchMcpSuggestions,
		suggestionForUrl,
		type McpSuggestion
	} from '$lib/mcp-suggestions.js';
	import type { McpServerInfo } from '$lib/types.js';
	import McpSuggestionDialog from './McpSuggestionDialog.svelte';
	import McpSuggestionIcon from './McpSuggestionIcon.svelte';
	import SettingsSection from './SettingsSection.svelte';

	let {
		servers,
		query,
		isAdmin,
		onAdded
	}: {
		/** The servers the user manages, to mark what is already added. */
		servers: McpServerInfo[];
		/** The page's search; narrows the list and expands it. */
		query: string;
		isAdmin: boolean;
		/** A suggestion that needs no sign-in was added. */
		onAdded: (server: McpServerInfo) => Promise<void>;
	} = $props();

	let expanded = $state(false);
	let dialogOpen = $state(false);
	let picked = $state<McpSuggestion | null>(null);

	const searching = $derived(query.trim().length > 0);
	const groups = $derived(searchMcpSuggestions(query));
	const matchCount = $derived(groups.reduce((sum, group) => sum + group.items.length, 0));
	const added = $derived(new Set(servers.map((server) => suggestionForUrl(server.url)?.id)));

	function pick(suggestion: McpSuggestion) {
		picked = suggestion;
		dialogOpen = true;
	}
</script>

{#snippet list(items: McpSuggestion[], label: string)}
	<ul class="grid gap-x-6 sm:grid-cols-2" aria-label={label}>
		{#each items as suggestion (suggestion.id)}
			<li class="flex min-w-0 items-center gap-3 py-2.5">
				<McpSuggestionIcon id={suggestion.id} />
				<div class="min-w-0 flex-1">
					<p class="flex flex-wrap items-center gap-x-2 text-sm font-medium">
						{suggestion.title}
						{#if suggestion.auth === 'oauth'}
							<Badge
								variant="outline"
								class="font-normal text-muted-foreground"
								title="You sign in with your own account">Account</Badge
							>
						{/if}
					</p>
					<p class="text-xs text-pretty text-muted-foreground">{suggestion.description}</p>
				</div>
				{#if added.has(suggestion.id)}
					<span class="flex items-center gap-1 px-2 text-xs text-muted-foreground">
						<CheckIcon class="size-3.5" />Added
					</span>
				{:else}
					<Button
						variant="outline"
						size="sm"
						aria-label="Add {suggestion.title}"
						onclick={() => pick(suggestion)}><PlusIcon class="size-4" />Add</Button
					>
				{/if}
			</li>
		{/each}
	</ul>
{/snippet}

{#if matchCount > 0}
	<SettingsSection
		title="Suggested"
		description={searching
			? `${matchCount} of ${MCP_SUGGESTION_COUNT} match`
			: 'Services that work with Chatty. Nothing connects until you add it.'}
	>
		{#if expanded || searching}
			{#each groups as group (group.title)}
				<div>
					<h3 class="text-xs font-medium text-muted-foreground">{group.title}</h3>
					{@render list(group.items, group.title)}
				</div>
			{/each}
		{:else}
			{@render list(FEATURED_MCP_SUGGESTIONS, 'Suggested MCP servers')}
		{/if}
		{#if !searching}
			<Button
				variant="ghost"
				size="sm"
				class="-ml-3 self-start"
				aria-expanded={expanded}
				onclick={() => (expanded = !expanded)}
				>{expanded ? 'Show fewer' : `Show all ${MCP_SUGGESTION_COUNT}`}</Button
			>
		{/if}
	</SettingsSection>
{/if}

<McpSuggestionDialog bind:open={dialogOpen} suggestion={picked} {isAdmin} {onAdded} />
