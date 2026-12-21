<script lang="ts">
	/*
	 * Dictation with a scripted engine: the real mic button and composer, with a
	 * sentence arriving after every "pause".
	 */
	import { toast } from 'svelte-sonner';
	import MicButton from '$lib/components/app/MicButton.svelte';
	import {
		PromptInput,
		PromptInputActions,
		PromptInputTextarea
	} from '$lib/components/ai/prompt-input/index.js';
	import { createDictation, type DictationSpeech } from '$lib/state/dictation.svelte.js';

	const SENTENCES = [
		'Remind me to call the plumber tomorrow morning.',
		'The kitchen tap is still dripping,',
		'and ask whether he can look at the boiler too.'
	];
	let input = $state('');
	let failNext = $state(false);
	let region: HTMLElement | undefined = $state();

	let recording = $state(false);
	let busy = $state(false);
	let failed = $state(false);
	let text = $state('');
	let next = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const add = () => (text = `${text} ${SENTENCES[next++ % SENTENCES.length]}`.trim());

	const speech: DictationSpeech = {
		supported: true,
		get recording() {
			return recording;
		},
		get busy() {
			return busy;
		},
		get failed() {
			return failed;
		},
		get display() {
			return text;
		},
		start() {
			recording = true;
			timer = setInterval(add, 1800);
		},
		stop() {
			if (!recording) return;
			clearInterval(timer);
			recording = false;
			busy = true;
			timer = setTimeout(() => {
				busy = false;
				if (failNext) failed = true;
				else add();
			}, 700);
		},
		cancel() {
			clearInterval(timer);
			recording = busy = failed = false;
			text = '';
		},
		take() {
			const taken = text;
			text = '';
			return taken;
		},
		retry() {
			failed = false;
			busy = true;
			timer = setTimeout(() => {
				busy = false;
				add();
			}, 700);
		},
		dropFailed: () => (failed = false),
		readFrequencyData: () => new Uint8Array(0)
	};

	const dictation = createDictation({
		speech,
		getInput: () => input,
		setInput: (value) => (input = value),
		textarea: () => region?.querySelector('textarea') ?? null,
		blocked: () => false,
		onerror: (message) => toast.error(message)
	});
</script>

<div bind:this={region} data-dictation>
	<PromptInput value={dictation.value} onValueChange={dictation.edit}>
		<PromptInputTextarea placeholder="Dictation: press the mic, put the cursor anywhere…" />
		<PromptInputActions class="justify-between">
			<div class="flex items-center gap-1"><MicButton {dictation} /></div>
			<label class="flex items-center gap-2 pr-2 text-xs text-muted-foreground">
				<input type="checkbox" bind:checked={failNext} /> Last part fails
			</label>
		</PromptInputActions>
	</PromptInput>
</div>
