<script lang="ts">
	// Screenshot harness: dictation (mic) next to voice mode (Voice button), and
	// the voice bar the Voice button opens, so the two can be compared side by side.
	import MicButton from '$lib/components/app/MicButton.svelte';
	import VoiceModeButton from '$lib/components/app/VoiceModeButton.svelte';
	import VoiceBar from '$lib/components/app/VoiceBar.svelte';
	import type { VoiceMode, VoicePhase } from '$lib/state/voice-mode.svelte.js';

	const idleSpeech = { supported: true, recording: false, start() {}, stop() {} };
	const recordingSpeech = { ...idleSpeech, recording: true };

	function fakeVoice(phase: VoicePhase, extra: Partial<VoiceMode> = {}): VoiceMode {
		return {
			phase,
			muted: false,
			interim: '',
			lastHeard: '',
			readLevel: () => 0.04,
			readPause: () => 0,
			tap() {},
			stop() {},
			setMuted() {},
			...extra
		} as unknown as VoiceMode;
	}
</script>

<div data-shot-shell class="flex w-full flex-col gap-5 bg-background p-6 text-foreground">
	<section class="flex flex-col gap-2">
		<p class="text-xs text-muted-foreground">Composer, empty: dictation mic · voice mode button</p>
		<div class="flex items-center justify-between rounded-3xl border bg-card p-3">
			<MicButton speech={idleSpeech} />
			<VoiceModeButton onclick={() => {}} />
		</div>
	</section>
	<section class="flex flex-col gap-2">
		<p class="text-xs text-muted-foreground">Composer, dictating</p>
		<div class="flex items-center justify-between rounded-3xl border bg-card p-3">
			<MicButton speech={recordingSpeech} />
			<VoiceModeButton blockedReason="Finish dictating first" onclick={() => {}} />
		</div>
	</section>
	<section class="flex flex-col gap-2">
		<p class="text-xs text-muted-foreground">Voice mode opened (listening)</p>
		<VoiceBar voice={fakeVoice('listening')} />
	</section>
	<section class="flex flex-col gap-2">
		<p class="text-xs text-muted-foreground">Voice mode, reply speaking</p>
		<VoiceBar voice={fakeVoice('speaking')} />
	</section>
	<!-- Talking grows the bar upward into a composer, so leave it room above. -->
	<section class="flex flex-col gap-2 pt-20">
		<p class="text-xs text-muted-foreground">Voice mode, user talking (bar expanded)</p>
		<VoiceBar
			voice={fakeVoice('hearing', { interim: "What's a good dinner I can make in twenty minutes" })}
		/>
	</section>
	<section class="flex flex-col gap-2">
		<p class="text-xs text-muted-foreground">Voice mode, muted</p>
		<VoiceBar voice={fakeVoice('listening', { muted: true })} />
	</section>
</div>
