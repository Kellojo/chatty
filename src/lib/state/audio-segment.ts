export type AudioSegment = {
	/** Ends the recording and resolves with everything it caught. */
	cut(): Promise<Blob>;
	/** Ends the recording and throws it away. */
	discard(): void;
};

/** The best recording format this browser's MediaRecorder offers for speech. */
export function recordingMimeType(): string {
	return MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
		? 'audio/webm;codecs=opus'
		: MediaRecorder.isTypeSupported('audio/webm')
			? 'audio/webm'
			: 'audio/mp4';
}

/**
 * Starts recording one stretch of speech. Voice mode and dictation record a
 * new one after every pause, so what was said can be transcribed meanwhile.
 */
export function recordSegment(stream: MediaStream): AudioSegment {
	// Its own buffer: the last data of a stopped recording arrives after the next one started.
	const chunks: Blob[] = [];
	const recorder = new MediaRecorder(stream, { mimeType: recordingMimeType() });
	recorder.ondataavailable = (event) => {
		if (event.data.size > 0) chunks.push(event.data);
	};
	recorder.start();
	return {
		cut: () =>
			new Promise((resolve) => {
				const done = () => resolve(new Blob(chunks, { type: recorder.mimeType }));
				// Already ended, e.g. because the microphone was unplugged.
				if (recorder.state === 'inactive') return done();
				recorder.onstop = done;
				recorder.stop();
			}),
		discard() {
			recorder.ondataavailable = null;
			if (recorder.state !== 'inactive') recorder.stop();
		}
	};
}
