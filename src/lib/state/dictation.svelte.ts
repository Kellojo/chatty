import { tick, untrack } from 'svelte';

/** A dictation engine: the browser's recognition or the server's speech to text. */
export type DictationSpeech = {
	readonly supported: boolean;
	readonly recording: boolean;
	readonly busy: boolean;
	readonly starting?: boolean;
	readonly failed?: boolean;
	readonly display: string;
	start(options?: { onError?: (message: string) => void }): void;
	stop(): void;
	cancel(): void;
	take(): string;
	retry?(): void;
	dropFailed?(): void;
	readFrequencyData(): Uint8Array;
};

/** `text` put into `input` at `at`, with spaces where words would run together. */
export function insertDictated(
	input: string,
	at: number,
	text: string
): { value: string; end: number } {
	if (!text) return { value: input, end: at };
	const before = input.slice(0, at);
	const after = input.slice(at);
	const head = before + (before && !/\s$/.test(before) ? ' ' : '') + text;
	return {
		value: head + (after && !/^[\s.,;:!?)]/.test(after) ? ' ' : '') + after,
		end: head.length
	};
}

/**
 * Where dictation goes on after the user edited the text around it: still
 * right behind what was dictated (which ended at `end` in `shown`).
 */
export function anchorAfterEdit(shown: string, end: number, edited: string): number {
	const after = shown.slice(end);
	if (edited.endsWith(after)) return edited.length - after.length;
	return edited.startsWith(shown.slice(0, end)) ? end : edited.length;
}

export type Dictation = ReturnType<typeof createDictation>;

/**
 * Dictation into a composer: what is said appears at the cursor while the user
 * talks and can be edited meanwhile. Create it while a component initializes.
 */
export function createDictation(options: {
	speech: DictationSpeech;
	/** The composer's own text, without what is being dictated. */
	getInput: () => string;
	setInput: (value: string) => void;
	textarea: () => HTMLTextAreaElement | null;
	/** Dictation isn't allowed (any more), e.g. the chat turned private. */
	blocked: () => boolean;
	onerror: (message: string) => void;
}) {
	const { speech, getInput, setInput } = options;
	/** Where in the input dictated text goes. */
	let at = $state(0);
	const active = $derived(speech.recording || speech.busy || !!speech.starting || !!speech.failed);
	const shown = $derived(insertDictated(getInput(), at, speech.display));
	/** Waiting for the last words, to send them along (see finish). */
	let waiting: ((value: string | null) => void)[] = [];

	function settleWaiting(value: string | null) {
		const settled = waiting;
		waiting = [];
		for (const resolve of settled) resolve(value);
	}

	/** Makes the text so far part of the input. */
	function commit() {
		const { value, end } = shown;
		speech.take();
		setInput(value);
		at = end;
	}

	// Done: the text stays in the composer. A failed part keeps it open for a retry.
	$effect(() => {
		if (active) {
			if (speech.failed) settleWaiting(null);
			return;
		}
		untrack(() => {
			if (speech.display) commit();
			settleWaiting(getInput());
		});
	});

	// Turned private mid-dictation: stop listening rather than keep sending audio out.
	$effect(() => {
		if (!options.blocked() || !active) return;
		untrack(() => {
			speech.stop();
			speech.dropFailed?.();
		});
	});

	// Words arriving would throw the text cursor to the end: put it back.
	$effect.pre(() => {
		const { value } = shown;
		if (!active) return;
		const el = untrack(options.textarea);
		if (!el || document.activeElement !== el || el.value === value) return;
		const { selectionStart, selectionEnd, value: old } = el;
		const grown = value.length - old.length;
		const start = untrack(() => at);
		const move = (position: number) => (position <= start ? position : position + grown);
		// At the very end the cursor follows the words.
		if (selectionStart === old.length) return;
		void tick().then(() => el.setSelectionRange(move(selectionStart), move(selectionEnd)));
	});

	$effect(() => () => {
		settleWaiting(null);
		speech.cancel();
	});

	return {
		get supported() {
			return speech.supported;
		},
		get recording() {
			return speech.recording;
		},
		get starting() {
			return !!speech.starting;
		},
		get busy() {
			return speech.busy && !speech.recording;
		},
		get failed() {
			return !!speech.failed;
		},
		/** Dictation is going on in some way, from asking for the microphone to a failed part. */
		get active() {
			return active;
		},
		/** The composer's text with what was dictated so far. */
		get value() {
			return shown.value;
		},
		start() {
			if (active) return;
			const input = getInput();
			at = Math.min(options.textarea()?.selectionEnd ?? input.length, input.length);
			speech.start({ onError: options.onerror });
		},
		stop: () => speech.stop(),
		/** Drops what was dictated; the composer's own text stays. */
		cancel: () => speech.cancel(),
		retry: () => speech.retry?.(),
		/** Discards the dictation; after a failed part, only that part. */
		dismiss: () => (speech.failed ? speech.dropFailed?.() : speech.cancel()),
		readFrequencyData: () => speech.readFrequencyData(),
		/** The user typed while dictating: `value` is the composer's text now. */
		edit(value: string) {
			if (active) {
				at = anchorAfterEdit(shown.value, shown.end, value);
				speech.take();
			}
			setInput(value);
		},
		/**
		 * Ends dictation and resolves with the whole text once the last words are
		 * in; null if some couldn't be transcribed, or it was already waiting.
		 */
		finish(): Promise<string | null> {
			if (!active) return Promise.resolve(shown.value);
			if (waiting.length > 0) return Promise.resolve(null);
			return new Promise((resolve) => {
				waiting.push(resolve);
				if (speech.failed) speech.retry?.();
				else speech.stop();
			});
		}
	};
}
