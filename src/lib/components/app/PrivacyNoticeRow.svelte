<script lang="ts">
	import LockIcon from '@lucide/svelte/icons/lock';
	import type { PrivacyNotice } from '$lib/private-data.js';

	/**
	 * In the reply, where it happened: the chat became private (for good). Either
	 * a tool handed the turn private data, or the automatic check found the
	 * user's message or the reply looked private. Quiet, like the tool rows
	 * around it, but marked so the moment stands out when scrolling back.
	 */
	let { notice }: { notice: PrivacyNotice } = $props();

	const what = $derived(
		notice.labels && notice.labels.length > 0 ? ` (${notice.labels.join(', ')})` : ''
	);
	const headline = $derived(
		notice.source === 'message'
			? `Your message looked like private data${what}, so this chat is now private.`
			: notice.source === 'reply'
				? `This reply looked like private data${what}, so this chat is now private.`
				: `This chat read ${notice.reason} and is now private.`
	);
</script>

<!-- A note, not a live region: replies are re-rendered on every load. -->
<p
	class="my-1.5 flex w-full min-w-0 items-start gap-2 rounded-lg border border-emerald-600/20 bg-emerald-500/5 px-2.5 py-1.5 text-[13px] leading-snug text-muted-foreground dark:border-emerald-400/20"
	role="note"
	data-privacy-notice
	data-privacy-source={notice.source ?? 'tool'}
>
	<!-- The same 20px icon slot as the tool rows, so the text lines up with their labels. -->
	<span class="flex size-5 shrink-0 items-center justify-center">
		<LockIcon class="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
	</span>
	<span class="min-w-0 pt-px">
		<span class="font-medium text-emerald-700 dark:text-emerald-300">{headline}</span>
		From here on only trusted models can continue it.
	</span>
</p>
