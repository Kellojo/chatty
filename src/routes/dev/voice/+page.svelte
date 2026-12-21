<script lang="ts">
	/*
	 * Dev playground: the real VoiceBar (and its Goo orb) in a chat-like column,
	 * driven by a simulated voice mode, so it can be tried without a speech to
	 * text setup. Hold the button (or Space) to "talk"; optionally use the real
	 * microphone for the level. Recognised words come from a script.
	 */
	import { onMount } from 'svelte';
	import DictationDemo from './DictationDemo.svelte';
	import VoiceBar from '$lib/components/app/VoiceBar.svelte';
	import type { VoiceMode, VoicePhase } from '$lib/state/voice-mode.svelte.js';

	const SCRIPT = [
		{
			q: "What's a good dinner I can make in twenty minutes?",
			a: 'Try a lemon garlic pasta: boil spaghetti, then toss it with olive oil, garlic, lemon zest and parmesan.'
		},
		{
			q: "What's on my calendar tomorrow morning?",
			a: 'You have standup at nine and the dentist at eleven thirty.'
		},
		{
			q: 'Explain how a heat pump works, briefly.',
			a: 'It moves heat instead of making it, pulling warmth from the outside air and pumping it indoors.'
		}
	];
	const SETTLE_MS = 700;

	let phase: VoicePhase = $state('listening');
	let muted = $state(false);
	let interim = $state('');
	let lastHeard = $state('');
	let messages: { role: 'user' | 'assistant'; text: string }[] = $state([
		{ role: 'user', text: 'Hey, can you help me plan tonight?' },
		{ role: 'assistant', text: 'Of course. What do you need: food, timing, or something to do?' }
	]);
	let held = $state(false);
	let micOn = $state(false);
	/** Words show up as they're said (browser recognition) or after a pause (server model). */
	let liveWords = $state(false);
	let said = 0;
	let turn = 0;
	let level = 0;
	let pausedAt = 0;
	let timers: ReturnType<typeof setTimeout>[] = [];
	let analyser: AnalyserNode | null = null;
	let samples = new Float32Array(512);

	const later = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms));
	const clearTimers = () => {
		timers.forEach(clearTimeout);
		timers = [];
	};

	function send() {
		const words = SCRIPT[turn % SCRIPT.length].q;
		said = 0;
		held = false;
		pausedAt = 0;
		lastHeard = words;
		phase = 'transcribing';
		messages.push({ role: 'user', text: words });
		later(600, () => {
			phase = 'thinking';
			later(1400, speak);
		});
	}

	function speak() {
		const reply = SCRIPT[turn % SCRIPT.length].a.split(' ');
		messages.push({ role: 'assistant', text: '' });
		const msg = messages[messages.length - 1];
		phase = 'speaking';
		reply.forEach((word, i) =>
			later(i * 270, () => {
				msg.text = reply.slice(0, i + 1).join(' ');
			})
		);
		later(reply.length * 270 + 500, () => {
			turn++;
			interim = '';
			phase = 'listening';
		});
	}

	const voice = {
		get active() {
			return phase !== 'off';
		},
		get phase() {
			return phase;
		},
		get muted() {
			return muted;
		},
		get interim() {
			return interim;
		},
		get lastHeard() {
			return lastHeard;
		},
		readLevel: () => level,
		readPause: () => (pausedAt ? Math.min(1, (performance.now() - pausedAt) / SETTLE_MS) : 0),
		readReply: () => null,
		tap() {
			if (phase === 'hearing') send();
			else if (phase === 'thinking' || phase === 'speaking') {
				clearTimers();
				turn++;
				interim = '';
				phase = 'listening';
			}
		},
		stop() {
			clearTimers();
			held = false;
			pausedAt = 0;
			interim = '';
			phase = 'off';
		},
		setMuted(value: boolean) {
			muted = value;
		}
	} as unknown as VoiceMode;

	function start() {
		muted = false;
		phase = 'starting';
		later(800, () => (phase = 'listening'));
	}

	function holdStart() {
		if (phase === 'off') return start();
		if (phase === 'speaking' || phase === 'thinking') voice.tap();
		if (phase === 'transcribing') return;
		held = true;
	}
	function holdEnd() {
		held = false;
	}

	async function toggleMic() {
		if (micOn) {
			micOn = false;
			analyser = null;
			return;
		}
		try {
			const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
			const ctx = new AudioContext();
			analyser = ctx.createAnalyser();
			analyser.fftSize = 512;
			samples = new Float32Array(analyser.fftSize);
			ctx.createMediaStreamSource(stream).connect(analyser);
			micOn = true;
		} catch {
			micOn = false;
		}
	}

	onMount(() => {
		// A speech-like envelope for the simulated voice.
		let syl = { next: 0, start: 0, dur: 0.15, amp: 0.7 };
		const talk = (t: number) => {
			if (t >= syl.next) {
				const dur = 0.09 + Math.random() * 0.14;
				syl = {
					start: t,
					dur,
					amp: 0.45 + Math.random() * 0.55,
					next: t + dur + (Math.random() < 0.22 ? 0.18 : 0.04)
				};
			}
			const p = (t - syl.start) / syl.dur;
			return p > 0 && p < 1 ? syl.amp * Math.pow(Math.sin(Math.PI * p), 0.7) : 0;
		};
		let frame = 0;
		let loud = 0;
		let quietSince = 0;
		let wordClock = 0;
		let last = performance.now();
		const tick = (now: number) => {
			const dt = Math.max(0, now - last) / 1000;
			last = Math.max(last, now);
			// Level as the listener reports it: RMS, which the orb maps with sqrt × 3.
			let rms = 0;
			if (micOn && analyser) {
				analyser.getFloatTimeDomainData(samples);
				let sum = 0;
				for (const v of samples) sum += v * v;
				rms = Math.sqrt(sum / samples.length);
			} else if (held) rms = Math.pow(talk(now / 1000) * 0.33, 2);
			level = muted || phase === 'off' || phase === 'starting' ? 0 : rms;
			const speaking = micOn ? level > 0.02 : held;

			if (phase === 'listening' && speaking && !muted) {
				loud += dt;
				if (loud > 0.05) {
					phase = 'hearing';
					wordClock = 0;
				}
			} else loud = 0;
			if (phase === 'hearing') {
				if (speaking) {
					pausedAt = 0;
					quietSince = 0;
					wordClock += dt;
					const words = SCRIPT[turn % SCRIPT.length].q.split(' ');
					if (wordClock > 0.26 && said < words.length) {
						wordClock = 0;
						said++;
						if (liveWords) interim = words.slice(0, said).join(' ');
					}
				} else {
					quietSince ||= now;
					if (now - quietSince > 150 && !pausedAt) pausedAt = now;
					if (now - quietSince > 400)
						interim = SCRIPT[turn % SCRIPT.length].q.split(' ').slice(0, said).join(' ');
					if (pausedAt && now - pausedAt >= SETTLE_MS) {
						quietSince = 0;
						send();
					}
				}
			}
			frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
		const down = (e: KeyboardEvent) => {
			if (e.code === 'Space' && !e.repeat && !(e.target instanceof HTMLButtonElement)) {
				e.preventDefault();
				holdStart();
			}
			if (e.key === 'Escape') voice.stop();
		};
		const up = (e: KeyboardEvent) => {
			if (e.code === 'Space') holdEnd();
		};
		addEventListener('keydown', down);
		addEventListener('keyup', up);
		return () => {
			cancelAnimationFrame(frame);
			clearTimers();
			removeEventListener('keydown', down);
			removeEventListener('keyup', up);
		};
	});
</script>

<svelte:head><title>Voice bar playground</title></svelte:head>

<div class="mx-auto flex h-dvh max-w-3xl flex-col px-4">
	<header class="flex flex-wrap items-center gap-2 border-b py-3">
		<h1 class="mr-auto text-sm font-semibold">Voice bar playground (dev only)</h1>
		<button
			type="button"
			class={[
				'h-9 rounded-full px-4 text-sm font-medium select-none',
				held ? 'bg-info text-white' : 'bg-muted'
			]}
			onpointerdown={holdStart}
			onpointerup={holdEnd}
			onpointerleave={holdEnd}
		>
			Hold to talk · or hold Space
		</button>
		<button
			type="button"
			class={[
				'h-9 rounded-full border px-4 text-sm',
				micOn && 'border-foreground bg-foreground text-background'
			]}
			onclick={toggleMic}
		>
			{micOn ? 'Real mic on' : 'Use real mic'}
		</button>
		<button
			type="button"
			class="h-9 rounded-full border px-4 text-sm"
			onclick={() => (liveWords = !liveWords)}
		>
			Words: {liveWords ? 'live' : 'after a pause'}
		</button>
	</header>

	<div class="flex flex-1 flex-col gap-4 overflow-y-auto py-6">
		{#each messages as message, i (i)}
			<div
				class={message.role === 'user'
					? 'max-w-[80%] self-end rounded-3xl bg-muted px-4 py-2'
					: 'max-w-[80%] self-start'}
			>
				{message.text}
			</div>
		{/each}
	</div>

	<div class="flex flex-col gap-4 pb-4">
		<DictationDemo />
		{#if phase !== 'off'}
			<VoiceBar {voice} />
		{:else}
			<div class="flex min-h-[114px] items-center justify-center rounded-3xl border bg-card">
				<button
					type="button"
					class="h-11 rounded-full bg-foreground px-5 text-sm font-medium text-background"
					onclick={start}
				>
					Start voice mode
				</button>
			</div>
		{/if}
	</div>
</div>
