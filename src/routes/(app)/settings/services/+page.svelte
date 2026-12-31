<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import CheckIcon from '@lucide/svelte/icons/check';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import AppWindowIcon from '@lucide/svelte/icons/app-window';
	import GaugeIcon from '@lucide/svelte/icons/gauge';
	import MapIcon from '@lucide/svelte/icons/map';
	import ScanSearchIcon from '@lucide/svelte/icons/scan-search';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import SettingsHeader from '$lib/components/app/settings/SettingsHeader.svelte';
	import SettingsSection from '$lib/components/app/settings/SettingsSection.svelte';
	import SettingsListItem from '$lib/components/app/settings/SettingsListItem.svelte';
	import ArtificialAnalysisDialog from '$lib/components/app/settings/services/ArtificialAnalysisDialog.svelte';
	import ProviderIcon from '$lib/components/app/ProviderIcon.svelte';
	import FirecrawlDialog from '$lib/components/app/settings/services/FirecrawlDialog.svelte';
	import GoogleMapsDialog from '$lib/components/app/settings/services/GoogleMapsDialog.svelte';
	import PresidioDialog from '$lib/components/app/settings/services/PresidioDialog.svelte';
	import WebSearchDialog from '$lib/components/app/settings/services/WebSearchDialog.svelte';
	import WebSearchModePanel from '$lib/components/app/settings/services/WebSearchModePanel.svelte';
	import {
		connectedProviders,
		WEB_SEARCH_NAMES,
		type WebSearchProvider
	} from '$lib/components/app/settings/services/web-search.js';
	import { formatAge } from '$lib/formats.js';
	import {
		clockTime,
		createClock
	} from '$lib/components/app/settings/artificial-analysis.svelte.js';
	import { streamed } from '$lib/state/streamed.svelte.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const aa = $derived(data.artificialAnalysis);
	const aaConnected = $derived(aa.aa.key.source !== null);
	const aaFailed = $derived(aaConnected && aa.aa.status.lastError !== null);

	/** Every service on this page; a new one adds its id and name here, a row and a dialog below. */
	const SERVICE_NAMES = {
		...WEB_SEARCH_NAMES,
		firecrawl: 'Firecrawl',
		'google-maps': 'Google Maps',
		'artificial-analysis': 'Artificial Analysis',
		presidio: 'Presidio'
	};
	type ServiceId = keyof typeof SERVICE_NAMES;
	const isServiceId = (id: string | null): id is ServiceId =>
		id !== null && Object.hasOwn(SERVICE_NAMES, id);

	/** The service whose settings dialog is open. */
	let configuring = $state<ServiceId | null>(null);
	/** Two-way binding for one service's dialog. */
	const dialogOpen = (id: ServiceId) => ({
		get: () => configuring === id,
		set: (open: boolean) => (configuring = open ? id : null)
	});
	const aaDialog = dialogOpen('artificial-analysis');
	const searxngDialog = dialogOpen('searxng');
	const braveDialog = dialogOpen('brave');
	const perplexityDialog = dialogOpen('perplexity');
	const firecrawlDialog = dialogOpen('firecrawl');
	const googleMapsDialog = dialogOpen('google-maps');
	const presidioDialog = dialogOpen('presidio');

	const ws = $derived(data.webSearch);
	const credits = streamed(() => data.firecrawlCredits);
	const firecrawl = $derived(data.render.firecrawl);
	const firecrawlCredits = $derived(credits.current ?? null);
	const firecrawlConnected = $derived(!!firecrawl.source || !!firecrawl.selfHosted);
	const googleMaps = $derived(data.maps.google);
	const presidioCheck = streamed(() => data.presidioChecked);
	const presidio = $derived(
		presidioCheck.pending ? data.presidio : (presidioCheck.current ?? data.presidio)
	);
	/** Set up, but it hasn't said yet what it detects. */
	const presidioChecking = $derived(presidioCheck.pending && !presidio.languages);
	/** Modes, Default and Backup only mean something with more than one provider. */
	const wsSeveral = $derived(connectedProviders(ws).length > 1);

	const clock = createClock();
	const retryAt = $derived(
		aa.aa.status.retryAfter && aa.aa.status.retryAfter > clock.now ? aa.aa.status.retryAfter : null
	);

	// Links like the Models page's "Manage" open a service's dialog directly.
	onMount(() => {
		const service = page.url.searchParams.get('configure');
		if (!isServiceId(service)) return;
		configuring = service;
		void goto(resolve('settings/services'), { replace: true, reset: false });
	});
</script>

<svelte:head><title>Services · Settings · Chatty</title></svelte:head>

<SettingsHeader
	title="Services"
	description="External services Chatty connects to. Keys are stored encrypted and only used on the server."
/>

{#snippet connectedBadge()}
	<Badge variant="secondary" class="text-success-foreground" title="Connected"
		><CheckIcon /><span class="max-sm:sr-only">Connected</span></Badge
	>
{/snippet}

{#snippet problemBadge(text: string)}
	<Badge variant="destructive"><CircleAlertIcon />{text}</Badge>
{/snippet}

{#snippet connectButton(id: ServiceId, connected: boolean)}
	<Button
		size="sm"
		variant="outline"
		aria-label={`${connected ? 'Configure' : 'Connect'} ${SERVICE_NAMES[id]}`}
		onclick={() => (configuring = id)}
	>
		{connected ? 'Configure' : 'Connect'}
	</Button>
{/snippet}

<!-- What the provider does next to the others, e.g. "Default · " before its key. -->
{#snippet wsRole(id: WebSearchProvider)}
	{#if wsSeveral && ws.mode === 'fallback' && ws.order.fallback[0] === id}
		<span class="font-medium text-foreground">Default</span> ·
	{:else if wsSeveral && ws.order.backup.includes(id)}
		<span class="font-medium text-foreground">Backup only</span> ·
	{/if}
{/snippet}

<SettingsSection
	title="Web search"
	description="Lets models search the web and news with the web_search tool. Connect one or more providers to turn it on."
	flush
>
	<ul class="divide-y divide-border/60 border-t border-border/60">
		<SettingsListItem title="SearXNG">
			{#snippet leading()}<ProviderIcon brand="searxng" decorative />{/snippet}
			{#snippet badges()}{#if ws.searxng.source}{@render connectedBadge()}{/if}{/snippet}
			{#snippet meta()}
				{#if ws.searxng.url}
					{@render wsRole('searxng')} <span class="font-mono">{ws.searxng.url}</span>
				{:else}
					Your own metasearch instance, also on a private network
				{/if}
			{/snippet}
			{#snippet trailing()}{@render connectButton('searxng', !!ws.searxng.source)}{/snippet}
		</SettingsListItem>
		<SettingsListItem title="Brave Search">
			{#snippet leading()}<ProviderIcon brand="brave" decorative />{/snippet}
			{#snippet badges()}{#if ws.brave.source}{@render connectedBadge()}{/if}{/snippet}
			{#snippet meta()}
				{#if ws.brave.hint}
					{@render wsRole('brave')}
					<span class="whitespace-nowrap">API key ••••{ws.brave.hint}</span>
				{:else}
					Brave's own index: web, news and places
				{/if}
			{/snippet}
			{#snippet trailing()}{@render connectButton('brave', !!ws.brave.source)}{/snippet}
		</SettingsListItem>
		<SettingsListItem title="Perplexity">
			{#snippet leading()}<ProviderIcon brand="perplexity" decorative />{/snippet}
			{#snippet badges()}{#if ws.perplexity.source}{@render connectedBadge()}{/if}{/snippet}
			{#snippet meta()}
				{#if ws.perplexity.hint}
					{@render wsRole('perplexity')}
					<span class="whitespace-nowrap">API key ••••{ws.perplexity.hint}</span>
				{:else}
					Ranked web results from Perplexity's Search API
				{/if}
			{/snippet}
			{#snippet trailing()}{@render connectButton('perplexity', !!ws.perplexity.source)}{/snippet}
		</SettingsListItem>
	</ul>
	{#if wsSeveral}
		<WebSearchModePanel info={ws} />
	{/if}
</SettingsSection>

<SettingsSection
	title="Other services"
	description="Page rendering, maps, model scores and private data detection. Each works on its own."
	flush
>
	<ul class="divide-y divide-border/60 border-t border-border/60">
		<SettingsListItem title="Firecrawl">
			{#snippet leading()}<AppWindowIcon class="size-4" />{/snippet}
			{#snippet badges()}{#if firecrawlConnected}{@render connectedBadge()}{/if}{/snippet}
			{#snippet meta()}
				{#if firecrawlCredits}
					Page rendering · <span class="whitespace-nowrap"
						>{firecrawlCredits.remaining.toLocaleString()} credits left</span
					>
				{:else if firecrawl.selfHosted}
					Page rendering · <span class="font-mono">{firecrawl.selfHosted}</span>
				{:else if firecrawl.hint}
					Page rendering · <span class="whitespace-nowrap">API key ••••{firecrawl.hint}</span>
				{:else}
					Renders blocked sites, JavaScript apps and PDFs
				{/if}
			{/snippet}
			{#snippet trailing()}{@render connectButton('firecrawl', firecrawlConnected)}{/snippet}
		</SettingsListItem>
		<SettingsListItem title="Google Maps">
			{#snippet leading()}<MapIcon class="size-4" />{/snippet}
			{#snippet badges()}{#if googleMaps.source}{@render connectedBadge()}{/if}{/snippet}
			{#snippet meta()}
				{#if googleMaps.source}
					Places and map tiles · <span class="whitespace-nowrap">API key ••••{googleMaps.hint}</span
					>
				{:else}
					Places with photos and reviews, and Google tiles for chat maps
				{/if}
			{/snippet}
			{#snippet trailing()}{@render connectButton('google-maps', !!googleMaps.source)}{/snippet}
		</SettingsListItem>
		<SettingsListItem title="Artificial Analysis">
			{#snippet leading()}<GaugeIcon class="size-4" />{/snippet}
			{#snippet badges()}
				{#if aaFailed}
					{@render problemBadge('Refresh failed')}
				{:else if aaConnected}
					{@render connectedBadge()}
				{/if}
			{/snippet}
			{#snippet meta()}
				{#if aaFailed}
					{#if retryAt}Retry at {clockTime(retryAt)} ·{/if}
					{aa.aa.status.lastError}
				{:else if aaConnected && aa.aa.status.fetchedAt}
					{aa.matched} of {aa.total} models ·
					<span class="whitespace-nowrap"
						>updated {formatAge(clock.now - aa.aa.status.fetchedAt)} ago</span
					>
				{:else}
					Intelligence Index scores to rank and sort the Models page
				{/if}
			{/snippet}
			{#snippet trailing()}{@render connectButton('artificial-analysis', aaConnected)}{/snippet}
		</SettingsListItem>
		<SettingsListItem title="Presidio">
			{#snippet leading()}<ScanSearchIcon class="size-4" />{/snippet}
			{#snippet badges()}
				{#if presidio.source && presidio.languages}
					{@render connectedBadge()}
				{:else if presidio.source && !presidioChecking}
					{@render problemBadge('Not reachable')}
				{/if}
			{/snippet}
			{#snippet meta()}
				{#if presidio.source && presidioChecking}
					Checking <span class="font-mono">{presidio.url}</span>…
				{:else if presidio.source && !presidio.languages}
					No answer from <span class="font-mono">{presidio.url}</span>
				{:else if presidio.url}
					Private data check · <span class="font-mono">{presidio.url}</span>
				{:else}
					Your own detector of contact, bank, card and ID details for the private data check
				{/if}
			{/snippet}
			{#snippet trailing()}{@render connectButton('presidio', !!presidio.source)}{/snippet}
		</SettingsListItem>
	</ul>
</SettingsSection>

<ArtificialAnalysisDialog
	bind:open={aaDialog.get, aaDialog.set}
	aa={aa.aa}
	matched={aa.matched}
	total={aa.total}
/>

<WebSearchDialog bind:open={searxngDialog.get, searxngDialog.set} provider="searxng" info={ws} />
<WebSearchDialog bind:open={braveDialog.get, braveDialog.set} provider="brave" info={ws} />
<WebSearchDialog
	bind:open={perplexityDialog.get, perplexityDialog.set}
	provider="perplexity"
	info={ws}
/>
<FirecrawlDialog
	bind:open={firecrawlDialog.get, firecrawlDialog.set}
	info={firecrawl}
	credits={firecrawlCredits}
/>
<GoogleMapsDialog bind:open={googleMapsDialog.get, googleMapsDialog.set} info={googleMaps} />
<PresidioDialog bind:open={presidioDialog.get, presidioDialog.set} info={presidio} />
