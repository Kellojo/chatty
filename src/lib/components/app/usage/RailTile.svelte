<script lang="ts">
	// A link in the rail's usage group, with a card beside it on hover and keyboard focus.
	import { LinkPreview } from 'bits-ui';
	import type { Snippet } from 'svelte';

	let {
		href,
		label,
		height,
		onclick,
		children,
		card
	}: {
		href: string;
		/** Says everything the tile shows: its content and the card are visual only. */
		label: string;
		height: number;
		onclick?: () => void;
		children: Snippet;
		card: Snippet;
	} = $props();
</script>

<LinkPreview.Root openDelay={150} closeDelay={100}>
	<LinkPreview.Trigger>
		{#snippet child({ props })}
			<!-- The primitive calls itself a button that opens a dialog; this is a link whose label
			     already says what the card shows. `href` is resolved by the caller. -->
			<!-- eslint-disable svelte/no-navigation-without-resolve -->
			<a
				{...props}
				{href}
				{onclick}
				role={undefined}
				aria-haspopup={undefined}
				aria-expanded={undefined}
				aria-controls={undefined}
				aria-label={label}
				style:height="{height}px"
				class="group/tile flex w-14 shrink-0 flex-col items-center justify-center gap-[5px] rounded-lg text-xs leading-none font-medium text-muted-foreground tabular-nums outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-foreground/10"
			>
				{@render children()}
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{/snippet}
	</LinkPreview.Trigger>
	<LinkPreview.Portal>
		<LinkPreview.Content
			side="right"
			sideOffset={10}
			collisionPadding={8}
			class="z-50 flex w-64 flex-col gap-3.5 rounded-xl border bg-popover p-3.5 text-[13px] text-popover-foreground shadow-xl duration-100 outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 motion-reduce:animate-none"
		>
			{@render card()}
		</LinkPreview.Content>
	</LinkPreview.Portal>
</LinkPreview.Root>
