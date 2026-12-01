<script lang="ts">
	import { resolve } from '$app/paths';
	import ShieldAlertIcon from '@lucide/svelte/icons/shield-alert';
	import ShieldOffIcon from '@lucide/svelte/icons/shield-off';
	import { privacyCheckCopy, type PrivacyCheck } from '$lib/private-data.js';
	import { cn } from '$lib/utils.js';

	/**
	 * A message's automatic privacy check when it needs a look: the message went
	 * out unchecked (slow, failed, paused), or a hit left the chat public. Under
	 * the message; a running or clean check is only a mark beside its time
	 * (PrivacyCheckMark), and one that made the chat private leaves the notice.
	 */
	let { check, class: className }: { check: PrivacyCheck; class?: string } = $props();

	const row = $derived(privacyCheckCopy(check).row);
</script>

{#if row}
	<!-- A note, not a live region: ChatView announces these. -->
	<p
		class={cn(
			'flex max-w-[92%] min-w-0 items-start gap-1.5 text-[13px] leading-snug',
			row.tone === 'warn' ? 'text-amber-700 dark:text-amber-300/80' : 'text-muted-foreground',
			className
		)}
		role="note"
		data-privacy-check={check.state}
	>
		<span class="flex size-5 shrink-0 items-center justify-center">
			{#if check.state === 'paused'}
				<ShieldOffIcon class="size-3.5" aria-hidden="true" />
			{:else}
				<ShieldAlertIcon class="size-3.5" aria-hidden="true" />
			{/if}
		</span>
		<span class="min-w-0 pt-px">
			{row.text}.
			{#if row.tone === 'warn'}
				<!-- The only states with something to do about them. Padded and pulled back
				     so the tap target is larger than the 13px text. -->
				<a
					href={resolve('/settings/private-data')}
					class="-mx-1 -my-0.5 rounded px-1 py-0.5 whitespace-nowrap underline underline-offset-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
					>Review settings</a
				>
			{/if}
		</span>
	</p>
{/if}
