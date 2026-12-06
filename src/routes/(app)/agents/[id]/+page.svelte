<script lang="ts">
	import LockIcon from '@lucide/svelte/icons/lock';
	import AgentEditor from '$lib/components/app/AgentEditor.svelte';
	import AgentHeader from '$lib/components/app/AgentHeader.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const builtin = $derived(data.agent.userId === null);
	// Bumped to discard edits: remounts the editor from the saved agent.
	let resets = $state(0);
</script>

<svelte:head><title>{data.agent.name} · Agents · Chatty</title></svelte:head>

<div class="flex min-h-0 flex-1 [scrollbar-gutter:stable] flex-col overflow-y-auto">
	<div class="mx-auto w-full max-w-4xl center-in-viewport p-4 md:p-6">
		<div class="flex w-full flex-col gap-6">
			<AgentHeader agent={data.agent} active="setup" timeFormat={data.timeFormat} />
			{#if builtin}
				<div
					class="flex items-start gap-3 rounded-2xl border border-border/70 bg-muted/40 px-4 py-3 text-sm"
				>
					<span
						class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-muted-foreground ring-1 ring-border/70"
						aria-hidden="true"
					>
						<LockIcon class="size-4" />
					</span>
					<div class="flex min-w-0 flex-col gap-0.5">
						<p class="font-medium">Built-in agent</p>
						<p class="text-pretty text-muted-foreground">
							It ships with Chatty, so its setup is read-only. You can still switch it on or off and
							run it.
						</p>
					</div>
				</div>
			{/if}
			<!-- Keyed so switching between agents starts the form over. -->
			{#key `${data.agent.id}:${resets}`}
				<AgentEditor
					agent={data.agent}
					groups={data.groups}
					mappings={data.mappings}
					tools={data.tools}
					codingEnvironments={data.codingEnvironments}
					timeFormat={data.timeFormat}
					timeZone={data.timeZone}
					privateData={data.privateData}
					readonly={builtin}
					onreset={() => resets++}
				/>
			{/key}
		</div>
	</div>
</div>
