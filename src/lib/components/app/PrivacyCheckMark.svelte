<script lang="ts">
	import ShieldIcon from '@lucide/svelte/icons/shield';
	import ShieldCheckIcon from '@lucide/svelte/icons/shield-check';
	import * as Tooltip from '$lib/components/ui/tooltip/index.js';
	import type { PrivacyCheckMarkCopy } from '$lib/private-data.js';
	import { cn } from '$lib/utils.js';

	/**
	 * Beside a message's time: its automatic privacy check running (a breathing
	 * shield), or done with nothing found (a shield with a check). Quiet, so a
	 * normal turn leaves no extra line behind, and in the same place throughout,
	 * so nothing moves when the check ends. Hover, focus or tap explains it.
	 */
	let { mark }: { mark: PrivacyCheckMarkCopy } = $props();

	// Taps don't hover: a tap toggles the explanation too.
	let open = $state(false);
</script>

<Tooltip.Provider delayDuration={200}>
	<Tooltip.Root bind:open>
		<Tooltip.Trigger>
			{#snippet child({ props })}
				<button
					{...props}
					type="button"
					aria-label={mark.label}
					data-privacy-check={mark.state}
					class={cn(
						// The invisible ::after widens the tap target on touch screens.
						"relative inline-flex h-5 items-center gap-1 rounded-md text-xs transition-colors after:absolute after:-inset-2.5 after:content-[''] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none pointer-fine:after:hidden",
						mark.inline ? 'px-0.5' : 'w-5 justify-center',
						mark.state === 'clear'
							? 'text-emerald-700/90 dark:text-emerald-400/90'
							: 'text-sky-700 dark:text-sky-400'
					)}
					onclick={() => (open = !open)}
				>
					{#if mark.state === 'clear'}
						<ShieldCheckIcon class="size-3.5 shrink-0" aria-hidden="true" />
					{:else}
						<ShieldIcon class="size-3.5 shrink-0 motion-safe:animate-pulse" aria-hidden="true" />
					{/if}
					{#if mark.inline}
						<span class="text-shimmer text-muted-foreground">{mark.inline}</span>
					{/if}
				</button>
			{/snippet}
		</Tooltip.Trigger>
		<Tooltip.Content side="top" align="end" collisionPadding={16} class="max-w-64">
			<span class="block text-left">
				<span class="block font-medium">{mark.label}.</span>
				<span class="mt-0.5 block opacity-75">{mark.detail}</span>
			</span>
		</Tooltip.Content>
	</Tooltip.Root>
</Tooltip.Provider>
