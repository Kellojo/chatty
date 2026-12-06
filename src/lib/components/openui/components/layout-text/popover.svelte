<script lang="ts">
	import { Popover } from 'bits-ui';
	import InfoIcon from '@lucide/svelte/icons/info';
	import RenderNode from '../../render-node.svelte';
	import type { OpenUIComponentProps } from '../../context.js';
	import Icon from './icon.svelte';
	import { plainTrigger } from './plain-trigger.js';

	let { props }: OpenUIComponentProps<{ trigger?: unknown; content?: unknown }> = $props();

	const trigger = $derived(plainTrigger(props.trigger));
	// A trigger that is only an icon gets a round 28px hit area (36px on touch) and a glyph of at
	// least 16px, so a small "sm" icon beside a label stays easy to see and hit; one with text
	// reads as a link that underlines on hover or focus.
	const iconOnly = $derived(
		trigger.length > 0 && trigger.every((p) => typeof p !== 'string' && p.typeName === 'Icon')
	);
	// A text trigger without its own icon gets a small info glyph, so it reads as "tap for more".
	const hasIcon = $derived(trigger.some((p) => typeof p !== 'string' && p.typeName === 'Icon'));
	const label = $derived(
		iconOnly ? 'More information' : trigger.filter((p) => typeof p === 'string').join(' ')
	);
</script>

{#if trigger.length > 0}
	<Popover.Root>
		<Popover.Trigger
			data-openui-popover-trigger
			aria-label={iconOnly ? label : undefined}
			class={[
				'group/trigger inline-flex w-fit max-w-full cursor-pointer items-center gap-1.5 text-left align-baseline outline-none focus-visible:ring-3 focus-visible:ring-ring/30',
				iconOnly
					? '-my-1 size-7 shrink-0 justify-center rounded-full text-muted-foreground hover:bg-foreground/8 hover:text-foreground aria-expanded:bg-foreground/8 aria-expanded:text-foreground pointer-coarse:size-9 [&_svg]:min-h-4 [&_svg]:min-w-4'
					: '-mx-1 rounded-md px-1 font-medium text-foreground underline-offset-4 hover:underline focus-visible:underline aria-expanded:underline'
			]}
		>
			{#each trigger as part, i (i)}
				{#if typeof part === 'string'}
					<span class="wrap-break-word">{part}</span>
				{:else if part.typeName === 'Icon'}
					<Icon props={part.props} node={part} />
				{:else}
					<RenderNode value={part} />
				{/if}
			{/each}
			{#if !hasIcon}
				<InfoIcon
					class="size-3.5 shrink-0 text-muted-foreground group-hover/trigger:text-foreground group-aria-expanded/trigger:text-foreground"
					aria-hidden="true"
				/>
			{/if}
		</Popover.Trigger>
		<Popover.Portal>
			<Popover.Content
				data-openui-popover
				sideOffset={6}
				collisionPadding={8}
				align="start"
				class="z-50 flex w-72 max-w-[calc(100vw-1rem)] flex-col gap-2 rounded-2xl border border-border/60 bg-popover p-3.5 text-sm leading-6 text-popover-foreground shadow-lg outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
			>
				{#if typeof props.content === 'string'}
					<p class="whitespace-pre-line">{props.content}</p>
				{:else}
					<RenderNode value={props.content} />
				{/if}
			</Popover.Content>
		</Popover.Portal>
	</Popover.Root>
{/if}
