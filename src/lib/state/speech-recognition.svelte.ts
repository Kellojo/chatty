import { browser } from '$app/environment';
import { canUseBrowserRecognition } from '$lib/private-speech.js';

interface SpeechRecognitionAlternative {
	transcript: string;
}

interface SpeechRecognitionResult {
	readonly isFinal: boolean;
	readonly [index: number]: SpeechRecognitionAlternative;
}

interface SpeechRecognitionEvent {
	readonly error?: string;
	readonly resultIndex: number;
	readonly results: SpeechRecognitionResult[];
}

type SpeechRecognitionInstance = {
	continuous: boolean;
	interimResults: boolean;
	lang: string;
	onerror: ((event: SpeechRecognitionEvent) => void) | null;
	onend: (() => void) | null;
	onresult: ((event: SpeechRecognitionEvent) => void) | null;
	start: () => void;
	stop: () => void;
	abort: () => void;
} | null;

type SpeechRecognitionCtor = new () => NonNullable<SpeechRecognitionInstance>;

/** The browser's recognition, looked up when needed (tests stub it). */
function recognitionCtor(): SpeechRecognitionCtor | null {
	if (!browser) return null;
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const w = window as any;
	return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as SpeechRecognitionCtor | null;
}

if (browser && !recognitionCtor()) {
	console.warn('Speech recognition is not supported in this browser');
}

/**
 * Dictation with the browser's own speech recognition. Never in a private
 * chat (`options.private`): Chrome sends the audio to Google, so a private
 * chat's recognition is reported unsupported and never constructed.
 */
export function createSpeechRecognition(
	options: {
		/** The chat is private (read on each start). Unset counts as private. */
		private?: () => boolean;
	} = {}
) {
	const allowed = () => canUseBrowserRecognition(options.private?.() ?? true);
	let recording = $state(false);
	let busy = $state(false);
	let finalTranscript = $state('');
	let interim = $state('');
	/** How many words were already handed over (see take). */
	let taken = $state(0);
	const display: string = $derived(
		(finalTranscript + ' ' + interim).split(/\s+/).filter(Boolean).slice(taken).join(' ')
	);

	let recognition: SpeechRecognitionInstance | null = null;
	let audioCtx: AudioContext | null = null;
	let analyser: AnalyserNode | null = null;
	let freqData = new Uint8Array(0);
	let freqStream: MediaStream | null = null;

	function onResult(event: SpeechRecognitionEvent) {
		let interimAccum = '';
		for (let i = event.resultIndex; i < event.results.length; i++) {
			const result = event.results[i];
			if (result.isFinal) {
				finalTranscript += ' ' + result[0].transcript;
			} else {
				interimAccum += result[0].transcript;
			}
		}
		interim = interimAccum.trim();
	}

	function cleanupAudio() {
		if (freqStream) {
			freqStream.getTracks().forEach((t) => t.stop());
			freqStream = null;
		}
		if (audioCtx) {
			audioCtx.close().catch(() => {});
			audioCtx = null;
			analyser = null;
			freqData = new Uint8Array(0);
		}
	}

	function onError(event: SpeechRecognitionEvent): string | undefined {
		const error = event.error;
		let message: string;
		if (error === 'not-allowed' || error === 'service-not-allowed') {
			message = 'Microphone access denied';
		} else if (error === 'no-speech') {
			message = 'No speech detected';
		} else if (error === 'network') {
			message = 'Speech recognition network error';
		} else {
			message = 'Speech recognition failed';
		}
		finish();
		return message;
	}

	/** Recognition is over; words it never settled on are kept as they were shown. */
	function finish() {
		recording = false;
		busy = false;
		cleanupAudio();
		finalTranscript = `${finalTranscript} ${interim}`.trim();
		interim = '';
	}

	function readFrequencyData(): Uint8Array {
		if (analyser) {
			analyser.getByteFrequencyData(freqData);
		}
		return freqData;
	}

	async function start(options?: { onError?: (message: string) => void }) {
		const Ctor = recognitionCtor();
		if (!Ctor || !allowed() || recording || busy) return;
		const r = new Ctor();
		r.continuous = true;
		r.interimResults = true;
		r.lang = navigator.language ?? 'en';

		recognition = r;
		finalTranscript = '';
		interim = '';
		taken = 0;

		r.onresult = onResult;
		const errHandler = (event: SpeechRecognitionEvent) => {
			const msg = onError(event);
			if (msg && options?.onError) {
				options.onError(msg);
			}
		};
		r.onerror = errHandler;
		r.onend = finish;

		try {
			recording = true;
			busy = true;

			// Open a parallel audio stream just for live waveform visualization.
			// Browser SpeechRecognition manages its own audio internally.
			try {
				freqStream = await navigator.mediaDevices.getUserMedia({ audio: true });
				audioCtx = new AudioContext();
				const source = audioCtx.createMediaStreamSource(freqStream);
				analyser = audioCtx.createAnalyser();
				analyser.fftSize = 256;
				analyser.smoothingTimeConstant = 0.7;
				source.connect(analyser);
				freqData = new Uint8Array(analyser.frequencyBinCount);
			} catch {
				// fine — waveform just won't render
			}

			// Cancelled while the browser was asking for the microphone.
			if (recognition !== r) {
				if (!recognition) cleanupAudio();
				return;
			}
			r.start();
		} catch (e) {
			console.error('Speech recognition start failed:', e);
			recording = false;
			busy = false;
			cleanupAudio();
		}
	}

	function stop() {
		if (recognition && recording) {
			recognition.stop();
		}
	}

	/** Drops everything dictated since `start` that wasn't taken yet. */
	function cancel() {
		if (recognition) {
			recognition.onresult = null;
			recognition.onerror = null;
			recognition.onend = null;
			try {
				recognition.abort();
			} catch {
				// isolate already destroyed
			}
			recognition = null;
		}
		cleanupAudio();
		recording = false;
		busy = false;
		finalTranscript = '';
		interim = '';
	}

	return {
		get supported() {
			return recognitionCtor() !== null && allowed();
		},
		get recording() {
			return recording;
		},
		get busy() {
			return busy;
		},
		/** The text so far that wasn't taken yet. */
		get display() {
			return display;
		},
		start,
		stop,
		cancel,
		/** Hands over the text so far; `display` goes on with what follows. */
		take(): string {
			const text = display;
			taken += text ? text.split(' ').length : 0;
			return text;
		},
		readFrequencyData
	};
}
