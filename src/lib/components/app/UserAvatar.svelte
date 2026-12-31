<script lang="ts">
	import { cn } from '$lib/utils.js';

	let {
		name,
		image = null,
		class: className
	}: {
		name: string;
		image?: string | null;
		/** Sizing (e.g. `size-7 text-xs`); the avatar is round and decorative. */
		class?: string;
	} = $props();

	/** The picture that didn't load (or that the CSP doesn't allow): the initials show instead. */
	let failed = $state<string | null>(null);

	const initials = $derived(
		name
			.split(/\s+/)
			.filter(Boolean)
			.slice(0, 2)
			.map((part) => part[0]?.toUpperCase() ?? '')
			.join('')
	);

	/**
	 * An `onerror` attribute would end up in the server's HTML, where the CSP blocks it, so this
	 * listens from the client and also checks for a picture that failed before that.
	 */
	function watchFailure(img: HTMLImageElement) {
		const src = image;
		const fail = () => (failed = src);
		if (img.complete && img.naturalWidth === 0) fail();
		img.addEventListener('error', fail);
		return () => img.removeEventListener('error', fail);
	}
</script>

{#if image && failed !== image}
	<img
		src={image}
		alt=""
		class={cn('size-7 shrink-0 rounded-full object-cover', className)}
		{@attach watchFailure}
	/>
{:else}
	<span
		class={cn(
			'flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium text-muted-foreground',
			className
		)}
		aria-hidden="true"
	>
		{initials}
	</span>
{/if}
