import { browser } from '$app/environment';
import { appendSpeechPrivacy, PRIVATE_SPEECH, type SpeechPrivacy } from '$lib/private-speech.js';
import { rms, TURN_DETECTION, VoiceActivity } from '$lib/voice-activity.js';
import { recordSegment, type AudioSegment } from './audio-segment.js';

/** How often the microphone level is measured, to find the pauses. */
const TICK_MS = 30;
/** Someone who never pauses is cut here anyway, to keep uploads small. */
const MAX_PART_MS = 120_000;
/** A forgotten microphone is switched off after this long. */
const MAX_DICTATION_MS = 600_000;
/** Max time to wait for a transcription response. */
const REQUEST_TIMEOUT = 30_000;
/** A part that couldn't be transcribed is tried once more after this long. */
const RETRY_DELAY_MS = 800;

/**
 * Sends a recording to the server's speech to text endpoint and returns the
 * transcript. `privacy` says which chat it is for; without it the server
 * treats the recording as private (trusted models only).
 */
export async function transcribeRecording(
	blob: Blob,
	sttModel: { providerId: string; modelId: string },
	signal?: AbortSignal,
	privacy: SpeechPrivacy = PRIVATE_SPEECH
): Promise<string> {
	const formData = new FormData();
	const extension = blob.type.includes('mp4') ? 'mp4' : 'webm';
	formData.append('audio', blob, `recording.${extension}`);
	formData.append('providerId', sttModel.providerId);
	formData.append('modelId', sttModel.modelId);
	appendSpeechPrivacy(formData, privacy);

	const timeout = AbortSignal.timeout(REQUEST_TIMEOUT);
	const res = await fetch('/api/speech/transcribe', {
		method: 'POST',
		credentials: 'include',
		body: formData,
		signal: signal ? AbortSignal.any([signal, timeout]) : timeout
	});

	if (!res.ok) {
		const data = (await res.json().catch(() => null)) as { error?: string } | null;
		throw new Error(data?.error ?? `Transcription failed (${res.status})`);
	}

	const { text } = (await res.json()) as { text: string };
	return text;
}

/** One stretch of speech between two pauses. */
type Part = {
	state: 'pending' | 'done' | 'failed';
	text: string;
	/** Kept until it is transcribed, so a failed part can be tried again. */
	audio: Blob | null;
};

/**
 * Dictation through the server's speech to text model. Each pause ends a part,
 * which is transcribed while the next one records, so the text appears as the
 * user goes. A part that fails keeps its audio for `retry`.
 */
export function createServerSpeechRecognition(
	sttModel: { providerId: string; modelId: string },
	options: {
		/** The chat being dictated into, read when a recording is sent (default: private). */
		privacy?: () => SpeechPrivacy;
	} = {}
) {
	const privacy = options.privacy ?? (() => PRIVATE_SPEECH);
	let starting = $state(false);
	let recording = $state(false);
	/** The microphone is off and the last part is being wrapped up. */
	let stopping = $state(false);
	let parts = $state<Part[]>([]);
	const pending = $derived(parts.some((p) => p.state === 'pending'));
	const busy = $derived(!recording && (stopping || pending));
	const failed = $derived(!recording && !busy && parts.some((p) => p.state === 'failed'));
	const display = $derived(
		parts
			.map((p) => p.text)
			.filter(Boolean)
			.join(' ')
	);

	let onError: ((message: string) => void) | undefined;
	/** Changes with every dictation, so late results of a cancelled one are dropped. */
	let session = new AbortController();
	let stream: MediaStream | null = null;
	let audioCtx: AudioContext | null = null;
	let spectrum: AnalyserNode | null = null;
	let spectrumData = new Uint8Array(0);
	let segment: AudioSegment | null = null;
	let segmentStartedAt = 0;
	/** The current recording got louder than the room at some point. */
	let segmentVoiced = false;
	/** Any speech was detected at all; if not, detection isn't trusted to skip anything. */
	let heard = false;
	let timer: ReturnType<typeof setInterval> | undefined;

	async function start(startOptions?: { onError?: (message: string) => void }) {
		if (starting || recording || busy || failed) return;
		onError = startOptions?.onError;
		session = new AbortController();
		const { signal } = session;
		starting = true;
		let opened: MediaStream;
		try {
			opened = await navigator.mediaDevices.getUserMedia({ audio: true });
		} catch (e) {
			if (signal.aborted) return;
			starting = false;
			onError?.(
				e instanceof DOMException && e.name === 'NotAllowedError'
					? 'Microphone access denied'
					: 'Failed to access microphone'
			);
			return;
		}
		// Cancelled while the browser was asking for the microphone.
		if (signal.aborted) {
			opened.getTracks().forEach((t) => t.stop());
			return;
		}
		stream = opened;
		audioCtx = new AudioContext();
		const source = audioCtx.createMediaStreamSource(stream);
		spectrum = audioCtx.createAnalyser();
		spectrum.fftSize = 256;
		spectrum.smoothingTimeConstant = 0.7;
		source.connect(spectrum);
		spectrumData = new Uint8Array(spectrum.frequencyBinCount);
		const analyser = audioCtx.createAnalyser();
		analyser.fftSize = 1024;
		source.connect(analyser);

		parts = [];
		heard = false;
		starting = false;
		recording = true;
		try {
			startSegment();
		} catch {
			cancel();
			onError?.('Could not start recording');
			return;
		}
		listenForPauses(analyser);
	}

	function listenForPauses(analyser: AnalyserNode) {
		const vad = new VoiceActivity(TURN_DETECTION);
		const samples = new Float32Array(analyser.fftSize);
		const startedAt = performance.now();
		let last = startedAt;
		timer = setInterval(() => {
			const now = performance.now();
			const dt = Math.min(500, now - last);
			last = now;
			analyser.getFloatTimeDomainData(samples);
			const level = rms(samples);
			if (level > vad.threshold) segmentVoiced = true;
			const event = vad.update(level, dt);
			if (event === 'start') heard = true;
			if (event === 'end' || (now - segmentStartedAt > MAX_PART_MS && heard)) {
				void cutPart();
				startSegment();
			}
			if (now - startedAt > MAX_DICTATION_MS) {
				onError?.('Dictation stops after 10 minutes');
				stop();
			}
		}, TICK_MS);
	}

	function startSegment() {
		if (!stream) return;
		segment = recordSegment(stream);
		segmentStartedAt = performance.now();
		segmentVoiced = false;
	}

	/** Ends the current recording and has it transcribed as the next part of the text. */
	async function cutPart() {
		const ended = segment;
		if (!ended) return;
		segment = null;
		const { signal } = session;
		parts.push({ state: 'pending', text: '', audio: null });
		const part = parts[parts.length - 1];
		part.audio = await ended.cut();
		if (!signal.aborted) await transcribe(part);
	}

	async function transcribe(part: Part) {
		const { signal } = session;
		const { audio } = part;
		if (!audio?.size) {
			part.state = 'done';
			return;
		}
		part.state = 'pending';
		for (let attempt = 0; ; attempt++) {
			try {
				const text = await transcribeRecording(audio, sttModel, signal, privacy());
				if (signal.aborted) return;
				part.text = text.trim();
				part.audio = null;
				part.state = 'done';
				return;
			} catch (e) {
				if (signal.aborted) return;
				if (attempt === 0) {
					await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
					if (signal.aborted) return;
					continue;
				}
				part.state = 'failed';
				onError?.(e instanceof Error ? e.message : 'Transcription failed');
				return;
			}
		}
	}

	/** Ends dictation; what was said last is still transcribed (see `busy`). */
	function stop() {
		if (starting) return cancel();
		if (!recording) return;
		const { signal } = session;
		recording = false;
		stopping = true;
		// Only silence since the last pause: models tend to make words up for it.
		if (heard && !segmentVoiced) {
			segment?.discard();
			segment = null;
		}
		void cutPart().finally(() => {
			if (!signal.aborted) stopping = false;
		});
		releaseMicrophone();
	}

	/** Drops everything dictated since `start` that wasn't taken yet. */
	function cancel() {
		session.abort();
		segment?.discard();
		segment = null;
		releaseMicrophone();
		starting = false;
		recording = false;
		stopping = false;
		parts = [];
	}

	function releaseMicrophone() {
		clearInterval(timer);
		stream?.getTracks().forEach((t) => t.stop());
		stream = null;
		void audioCtx?.close().catch(() => {});
		audioCtx = null;
		spectrum = null;
		spectrumData = new Uint8Array(0);
	}

	return {
		get supported() {
			return browser && !!navigator.mediaDevices?.getUserMedia;
		},
		/** Waiting for the microphone. */
		get starting() {
			return starting;
		},
		get recording() {
			return recording;
		},
		/** Recording has ended and text is still on its way. */
		get busy() {
			return busy;
		},
		/** Part of it couldn't be transcribed: `retry` or `dropFailed`. */
		get failed() {
			return failed;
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
			parts = parts.filter((p) => p.state !== 'done');
			return text;
		},
		retry() {
			for (const part of parts) if (part.state === 'failed') void transcribe(part);
		},
		dropFailed() {
			parts = parts.filter((p) => p.state !== 'failed');
		},
		readFrequencyData(): Uint8Array {
			spectrum?.getByteFrequencyData(spectrumData as Uint8Array<ArrayBuffer>);
			return spectrumData;
		}
	};
}
