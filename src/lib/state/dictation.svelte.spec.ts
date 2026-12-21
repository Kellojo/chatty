import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { userEvent } from 'vitest/browser';
import {
	anchorAfterEdit,
	createDictation,
	insertDictated,
	type Dictation
} from './dictation.svelte.js';
import { createServerSpeechRecognition } from './server-speech-recognition.svelte.js';
import { createSpeechRecognition } from './speech-recognition.svelte.js';

/** Audio only runs after a user gesture. */
async function unlock(ctx: AudioContext) {
	const button = document.createElement('button');
	button.textContent = 'Dictate';
	button.onclick = () => void ctx.resume();
	document.body.append(button);
	await userEvent.click(button);
	button.remove();
}

/** A fake microphone: room noise with a loud tone at the scripted times. */
async function fakeMicrophone() {
	const ctx = new AudioContext();
	await unlock(ctx);
	const tone = ctx.createOscillator();
	const gain = ctx.createGain();
	gain.gain.value = 0.003;
	const out = ctx.createMediaStreamDestination();
	tone.connect(gain).connect(out);
	tone.start();
	vi.spyOn(navigator.mediaDevices, 'getUserMedia').mockImplementation(async () =>
		out.stream.clone()
	);
	return {
		speak(...speech: [atMs: number, forMs: number][]) {
			const t0 = ctx.currentTime;
			for (const [at, ms] of speech) {
				gain.gain.setValueAtTime(0.2, t0 + at / 1000);
				gain.gain.setValueAtTime(0.003, t0 + (at + ms) / 1000);
			}
		}
	};
}

/** Answers transcriptions in turn; `null` fails. */
function transcripts(...texts: (string | null)[]) {
	const fetchMock = vi.fn(async () => {
		const text = texts.shift() ?? null;
		return text === null
			? Response.json({ error: 'Model is down' }, { status: 502 })
			: Response.json({ text });
	});
	vi.stubGlobal('fetch', fetchMock);
	return fetchMock;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(done: () => boolean, ms = 8000) {
	const deadline = performance.now() + ms;
	while (!done() && performance.now() < deadline) await wait(30);
}

let cleanup: (() => void) | undefined;
function composer(initial: string, caret = initial.length) {
	const textarea = document.createElement('textarea');
	textarea.value = initial;
	textarea.setSelectionRange(caret, caret);
	let input = $state(initial);
	const onerror = vi.fn();
	let dictation!: Dictation;
	cleanup = $effect.root(() => {
		dictation = createDictation({
			speech: createServerSpeechRecognition({ providerId: 'p', modelId: 'm' }),
			getInput: () => input,
			setInput: (value) => (input = value),
			textarea: () => textarea,
			blocked: () => false,
			onerror
		});
	});
	flushSync();
	return { dictation, onerror, input: () => input };
}

afterEach(() => {
	cleanup?.();
	cleanup = undefined;
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('dictated text in the composer', () => {
	it('goes in at the cursor, spaced from the words around it', () => {
		expect(insertDictated('', 0, 'hello')).toEqual({ value: 'hello', end: 5 });
		expect(insertDictated('Buy today', 3, 'milk')).toEqual({ value: 'Buy milk today', end: 8 });
		expect(insertDictated('Buy.', 3, 'milk')).toEqual({ value: 'Buy milk.', end: 8 });
	});

	it('goes on behind what was dictated, wherever the user edits', () => {
		const shown = 'Buy milk today';
		expect(anchorAfterEdit(shown, 8, 'Please buy milk today')).toBe(15);
		expect(anchorAfterEdit(shown, 8, 'Buy milk tomorrow')).toBe(8);
		expect(anchorAfterEdit('Buy milk', 8, 'Buy milk and')).toBe(12);
	});
});

describe('dictation with server speech to text', () => {
	it('shows each part after its pause and keeps the text when it ends', async () => {
		const mic = await fakeMicrophone();
		const fetchMock = transcripts('First part.', 'Second part.');
		const { dictation, input } = composer('Note: end', 5);
		dictation.start();
		await until(() => dictation.recording);
		mic.speak([600, 900], [2800, 900]);

		await until(() => dictation.value !== 'Note: end');
		expect(dictation.recording).toBe(true);
		expect(dictation.value).toBe('Note: First part. end');

		// Edited meanwhile: nothing is doubled, and the next part follows the first.
		dictation.edit('My note: First part. end');
		await until(() => dictation.value.includes('Second'));
		dictation.stop();
		await until(() => !dictation.active);
		flushSync();
		expect(input()).toBe('My note: First part. Second part. end');
		// The silence at the end isn't transcribed.
		expect(fetchMock).toHaveBeenCalledTimes(2);
	}, 20_000);

	it('sends the last words along when finished mid-sentence', async () => {
		const mic = await fakeMicrophone();
		transcripts('call mom');
		const { dictation } = composer('Please');
		dictation.start();
		await until(() => dictation.recording);
		mic.speak([500, 5000]);
		await wait(1300);
		expect(await dictation.finish()).toBe('Please call mom');
	}, 20_000);

	it('keeps a failed recording for a retry', async () => {
		const mic = await fakeMicrophone();
		// Tried twice on its own, then again when asked.
		const fetchMock = transcripts(null, null, 'got it now');
		const { dictation, onerror, input } = composer('');
		dictation.start();
		await until(() => dictation.recording);
		mic.speak([500, 5000]);
		await wait(1300);
		expect(await dictation.finish()).toBeNull();
		expect(dictation.failed).toBe(true);
		expect(onerror).toHaveBeenCalledExactlyOnceWith('Model is down');
		dictation.retry();
		await until(() => !dictation.active);
		flushSync();
		expect(input()).toBe('got it now');
		expect(fetchMock).toHaveBeenCalledTimes(3);
	}, 20_000);

	it('drops everything when cancelled, also while the microphone opens', async () => {
		await fakeMicrophone();
		const fetchMock = transcripts('nope');
		const { dictation, input } = composer('Keep me');
		dictation.start();
		dictation.cancel();
		await wait(100);
		expect(dictation.active).toBe(false);
		dictation.start();
		await until(() => dictation.recording);
		await wait(300);
		dictation.cancel();
		await wait(100);
		expect(dictation.active).toBe(false);
		expect(input()).toBe('Keep me');
		expect(fetchMock).not.toHaveBeenCalled();
	}, 20_000);
});

describe('dictation with browser recognition', () => {
	it('hands words over once, though the browser keeps repeating them', async () => {
		type Result = { isFinal: boolean; 0: { transcript: string } };
		let engine!: { onresult: (e: { resultIndex: number; results: Result[] }) => void };
		vi.stubGlobal(
			'SpeechRecognition',
			class {
				onresult = null;
				constructor() {
					engine = this as unknown as typeof engine;
				}
				start() {}
				stop() {}
				abort() {}
			}
		);
		vi.spyOn(navigator.mediaDevices, 'getUserMedia').mockRejectedValue(new Error('no mic'));
		const speech = createSpeechRecognition({ private: () => false });
		await speech.start();
		const hear = (transcript: string, isFinal: boolean) =>
			engine.onresult({ resultIndex: 0, results: [{ isFinal, 0: { transcript } }] });
		hear('buy some', false);
		expect(speech.take()).toBe('buy some');
		expect(speech.display).toBe('');
		hear('buy some milk', true);
		expect(speech.display).toBe('milk');
		speech.cancel();
	});
});
