<script lang="ts">
	/*
	 * Dev playground: a conversation rendered by the real MessageTimeline twice,
	 * with an agent's commentary spelled out (old) and folded into a log (new),
	 * finished or replayed step by step as if the run were live.
	 */
	import { setToolImageSource } from '$lib/components/ai/tool-call-card/tool-output-context.js';
	import MessageTimeline from '$lib/components/app/MessageTimeline.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import type { UIMessage } from '$lib/types.js';

	let { data } = $props();

	const STEP_MS = 1100;

	let sampleIndex = $state(0);
	/** Parts of the last reply shown while replaying; null shows the finished chat. */
	let shown = $state<number | null>(null);
	let replayStart = $state(0);
	let playing = $state(false);
	const heights = $state({ old: 0, new: 0 });

	const sample = $derived(data.samples[sampleIndex]);
	const reply = $derived(sample.messages[sample.messages.length - 1]);

	setToolImageSource((id) => {
		const url = sample.images?.[id];
		return url ? { url, thumbUrl: url } : null;
	});

	type Times = { startedAt?: number; completedAt?: number };
	const timesOf = (part: unknown) =>
		(part as { providerMetadata?: { t3?: Times } }).providerMetadata?.t3;

	/** The reply so far, its clock moved to now and its newest step still running. */
	function partialReply(message: UIMessage, count: number): UIMessage {
		const first = message.parts.map(timesOf).find((t) => t?.startedAt)?.startedAt;
		const shift = first ? replayStart - first : 0;
		const parts = message.parts.slice(0, count).map((part, i) => {
			const times = timesOf(part);
			if (times?.startedAt) {
				return {
					...part,
					providerMetadata: {
						t3: {
							startedAt: times.startedAt + shift,
							completedAt: (times.completedAt ?? times.startedAt) + shift
						}
					}
				};
			}
			return i === count - 1 && 'state' in part && part.type === 'dynamic-tool'
				? { ...part, state: 'input-available', output: undefined }
				: part;
		});
		return { ...message, parts } as UIMessage;
	}

	const messages = $derived(
		shown === null ? sample.messages : [...sample.messages.slice(0, -1), partialReply(reply, shown)]
	);

	function finish() {
		playing = false;
		shown = null;
	}
	function replay() {
		replayStart = Date.now();
		shown = 1;
		playing = true;
	}

	$effect(() => {
		if (!playing) return;
		const timer = setInterval(() => {
			if (shown === null || shown >= reply.parts.length) finish();
			else shown += 1;
		}, STEP_MS);
		return () => clearInterval(timer);
	});

	/** Keeps a replaying column at its newest step, as the chat does. */
	function follow(node: HTMLElement) {
		const observer = new ResizeObserver(() => {
			if (shown !== null) node.scrollTop = node.scrollHeight;
		});
		observer.observe(node.firstElementChild!);
		return () => observer.disconnect();
	}
</script>

<svelte:head><title>Chat log: old and new</title></svelte:head>

{#snippet column(key: 'old' | 'new', title: string, hint: string)}
	<section class="flex min-h-0 min-w-0 flex-col" aria-label={title}>
		<header class="flex items-baseline gap-2 border-b px-4 py-2 text-sm">
			<h2 class="font-semibold">{title}</h2>
			<p class="min-w-0 truncate text-muted-foreground max-lg:hidden">{hint}</p>
			<span class="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
				{heights[key].toLocaleString('en-US')} px tall
			</span>
		</header>
		<div class="min-h-0 flex-1 overflow-y-auto" {@attach follow}>
			<div bind:clientHeight={heights[key]}>
				{#key sampleIndex}
					<MessageTimeline
						{messages}
						streaming={shown !== null}
						conversationId="dev-chat-log"
						centerInViewport={false}
						foldCommentary={key === 'new'}
					/>
				{/key}
			</div>
		</div>
	</section>
{/snippet}

<div class="flex h-dvh flex-col bg-background text-foreground">
	<div class="flex flex-wrap items-center gap-2 border-b px-4 py-2">
		<label class="flex min-w-0 items-center gap-2 text-sm">
			<span class="max-sm:sr-only">Chat</span>
			<select
				class="h-8 min-w-0 rounded-md border bg-card px-2 text-sm"
				value={sampleIndex}
				onchange={(e) => {
					finish();
					sampleIndex = Number(e.currentTarget.value);
				}}
			>
				{#each data.samples as s, i (s.name)}<option value={i}>{s.name}</option>{/each}
			</select>
		</label>
		<div class="ml-auto flex items-center gap-2">
			{#if shown === null}
				<Button size="sm" onclick={replay}>Replay as a live run</Button>
			{:else}
				<Button size="sm" variant="outline" onclick={() => (playing = !playing)}>
					{playing ? 'Pause' : 'Continue'}
				</Button>
				<Button size="sm" onclick={finish}>Show finished</Button>
			{/if}
		</div>
	</div>
	<div class="grid min-h-0 flex-1 max-md:grid-rows-2 max-md:divide-y md:grid-cols-2 md:divide-x">
		{@render column('old', 'Old', 'every note at full size')}
		{@render column('new', 'New', 'notes and steps in one row')}
	</div>
</div>
