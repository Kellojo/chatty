<script lang="ts">
	import { getContext, type Component } from 'svelte';
	import FileIcon from '@lucide/svelte/icons/file';
	import FileTextIcon from '@lucide/svelte/icons/file-text';
	import FileCodeIcon from '@lucide/svelte/icons/file-code';
	import FileImageIcon from '@lucide/svelte/icons/file-image';
	import SheetIcon from '@lucide/svelte/icons/sheet';
	import FileXIcon from '@lucide/svelte/icons/file-x';
	import FileArchiveIcon from '@lucide/svelte/icons/file-archive';
	import DownloadIcon from '@lucide/svelte/icons/download';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import { buttonVariants } from '$lib/components/ui/button/index.js';
	import WidgetCard from './widget-card.svelte';

	type Payload = {
		name: string;
		path: string;
	};

	type Props = {
		code: string;
		isIncomplete: boolean;
	};

	let { code, isIncomplete }: Props = $props();

	// Outside a conversation (the gallery, a share view) there is no workspace to serve from.
	const conversationId = getContext<string | null | undefined>('conversationId');

	const data = $derived.by((): Payload | null => {
		if (isIncomplete) return null;
		try {
			const parsed = JSON.parse(code) as Payload;
			if (typeof parsed !== 'object' || parsed === null) return null;
			if (typeof parsed.name !== 'string' || typeof parsed.path !== 'string') return null;
			return parsed;
		} catch {
			return null;
		}
	});

	const url = $derived.by(() => {
		if (!data || !conversationId) return null;
		const encodedPath = data.path.split('/').map(encodeURIComponent).join('/');
		return `/api/chat/${encodeURIComponent(conversationId)}/workspace-files/${encodedPath}`;
	});

	/**
	 * Whether the file is there to download: a HEAD request (the GET route answers it)
	 * before offering the buttons, so a missing file says so instead of a dead download.
	 */
	let availability = $state<{ url: string; ok: boolean } | null>(null);
	const missing = $derived(!!data && (!url || (availability?.url === url && !availability.ok)));
	$effect(() => {
		const target = url;
		if (!target) return;
		const controller = new AbortController();
		fetch(target, { method: 'HEAD', signal: controller.signal })
			.then((res) => (availability = { url: target, ok: res.ok }))
			// A network hiccup isn't proof it's gone: keep the buttons.
			.catch(() => undefined);
		return () => controller.abort();
	});

	const KINDS: [RegExp, Component<{ class?: string }>][] = [
		[/^(png|jpe?g|gif|webp|svg|avif|bmp|ico)$/, FileImageIcon],
		[/^(csv|tsv|xlsx?|ods)$/, SheetIcon],
		[/^(zip|tar|gz|tgz|7z|rar)$/, FileArchiveIcon],
		[
			/^(html?|css|js|ts|jsx|tsx|json|py|sh|svelte|xml|ya?ml|sql|go|rs|java|c|cpp|rb)$/,
			FileCodeIcon
		],
		[/^(md|txt|pdf|docx?|rtf|log)$/, FileTextIcon]
	];

	const ext = $derived(data?.name.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() ?? '');
	const icon = $derived(
		missing ? FileXIcon : (KINDS.find(([re]) => re.test(ext))?.[1] ?? FileIcon)
	);
	// Show where the file lives when that adds something beyond its name.
	const subtitle = $derived.by(() => {
		if (!data) return null;
		if (missing) return url ? 'Unavailable · not in this chat’s workspace' : 'Unavailable here';
		const kind = ext ? `${ext.toUpperCase()} file` : 'File';
		return data.path !== data.name ? `${kind} · ${data.path}` : kind;
	});

	const action = buttonVariants({ variant: 'ghost', size: 'icon-sm' });
</script>

<WidgetCard
	{icon}
	status={data ? 'ready' : isIncomplete ? 'loading' : 'error'}
	loadingLabel="Preparing file…"
	errorLabel="Could not show file"
	raw={code}
	title={data?.name}
	{subtitle}
	divided={false}
>
	{#snippet meta()}
		{#if url && !missing}
			<!-- eslint-disable svelte/no-navigation-without-resolve -->
			<a
				href={url}
				target="_blank"
				rel="noopener noreferrer"
				class={action}
				aria-label="Open {data?.name} in a new tab"
				title="Open in new tab"
			>
				<ExternalLinkIcon class="size-4" aria-hidden="true" />
			</a>
			<a href={url} download class={action} aria-label="Download {data?.name}" title="Download">
				<DownloadIcon class="size-4" aria-hidden="true" />
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{:else if missing}
			<!-- A greyed-out Download keeps the state legible: the file is known, just not here. -->
			<button
				type="button"
				class="{action} cursor-not-allowed opacity-50 hover:bg-transparent hover:text-current dark:hover:bg-transparent"
				aria-disabled="true"
				aria-label="Download {data?.name} (unavailable)"
				title="Download unavailable"
			>
				<DownloadIcon class="size-4" aria-hidden="true" />
			</button>
		{/if}
	{/snippet}
</WidgetCard>
