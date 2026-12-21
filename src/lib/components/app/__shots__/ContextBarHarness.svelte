<script lang="ts">
	// Screenshot harness for the start page's coding context bar (project, branch, permissions).
	import { onMount } from 'svelte';
	import {
		PromptInput,
		PromptInputTextarea,
		PromptInputActions
	} from '$lib/components/ai/prompt-input/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import MicIcon from '@lucide/svelte/icons/mic';
	import PaperclipIcon from '@lucide/svelte/icons/paperclip';
	import ArrowUpIcon from '@lucide/svelte/icons/arrow-up';
	import CodingEffortSelect from '$lib/components/app/CodingEffortSelect.svelte';
	import CodingModelSelect from '$lib/components/app/CodingModelSelect.svelte';
	import CodingContextBar from '$lib/components/app/CodingContextBar.svelte';
	import { CodingTaskState } from '$lib/state/coding-task.svelte.js';
	import type { CodingEnvironment } from '$lib/coding-environments.js';

	let { envCount = 1 }: { envCount?: number } = $props();

	const env = (id: string, name: string): CodingEnvironment => ({
		id,
		name,
		baseUrl: `http://${name}:3773`,
		enabled: true,
		status: 'online',
		serverVersion: null,
		environmentLabel: null,
		lastError: null,
		lastCheckedAt: null,
		lastSyncedAt: null,
		createdAt: 0
	});
	const envs = [env('env-1', 'workstation'), env('env-2', 'build-server')].slice(0, envCount);
	const task = new CodingTaskState(envs);
	let input = $state('');

	onMount(() => task.init());
</script>

<div class="mx-auto flex w-full max-w-2xl flex-col items-center gap-5 pt-6">
	<h1 class="text-center text-2xl font-semibold">What can I help you with?</h1>
	<div class="w-full">
		<PromptInput value={input} onValueChange={(v) => (input = v)}>
			<PromptInputTextarea placeholder="Describe a task…" />
			<PromptInputActions class="justify-between">
				<div class="flex min-w-0 items-center gap-1">
					<CodingModelSelect state={task} class="w-40 min-w-0 shrink sm:w-64" />
					<CodingEffortSelect state={task} class="max-sm:px-2.5 max-sm:[&>svg]:hidden" />
					<Button variant="ghost" size="icon" aria-label="Attach files">
						<PaperclipIcon class="size-4" />
					</Button>
					<Button variant="ghost" size="icon" aria-label="Dictate"
						><MicIcon class="size-4" /></Button
					>
				</div>
				<Button size="sm" aria-label="Send" disabled={!task.draft}>
					<ArrowUpIcon class="size-4" />
				</Button>
			</PromptInputActions>
		</PromptInput>
		<div class="relative mt-3">
			<CodingContextBar state={task} />
		</div>
	</div>
</div>
