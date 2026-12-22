<script lang="ts">
	import { toast } from 'svelte-sonner';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import CheckIcon from '@lucide/svelte/icons/check';
	import CopyIcon from '@lucide/svelte/icons/copy';

	/** The task menu's "Copy branch", which confirms in place and keeps the menu open. */
	let { branch }: { branch: string } = $props();

	/**
	 * Branch names share prefixes ("claude/…", "feature/…"), so a long one keeps
	 * its end and gives up the middle, cutting at a word break where it can.
	 */
	const TAIL = 12;
	const split = $derived.by(() => {
		if (branch.length <= TAIL * 2) return { head: branch, tail: '' };
		const from = branch.length - TAIL;
		// Widen the tail back to the nearest word break, so it keeps at least TAIL characters.
		const cut = Math.max(...['-', '/', '_', '.'].map((c) => branch.lastIndexOf(c, from - 1)));
		const at = cut >= from - 8 ? cut + 1 : from;
		return { head: branch.slice(0, at), tail: branch.slice(at) };
	});

	let copied = $state(false);
	let copiedTimer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => () => clearTimeout(copiedTimer));

	async function copy(event: Event) {
		event.preventDefault();
		try {
			await navigator.clipboard.writeText(branch);
			copied = true;
			clearTimeout(copiedTimer);
			copiedTimer = setTimeout(() => (copied = false), 1500);
		} catch {
			toast.error('Failed to copy');
		}
	}
</script>

<DropdownMenu.Item onSelect={copy} title={branch}>
	{#if copied}
		<CheckIcon class="size-4 text-emerald-600! dark:text-emerald-400!" />
	{:else}
		<CopyIcon class="size-4" />
	{/if}
	<span class="shrink-0">{copied ? 'Branch copied' : 'Copy branch'}</span>
	<span
		class="ml-auto flex min-w-0 pl-2 font-mono text-[13px] font-normal text-muted-foreground"
		aria-hidden={copied}
	>
		<span class="truncate">{split.head}</span>
		{#if split.tail}<span class="shrink-0">{split.tail}</span>{/if}
	</span>
</DropdownMenu.Item>
<span class="sr-only" aria-live="polite">{copied ? 'Branch name copied' : ''}</span>
