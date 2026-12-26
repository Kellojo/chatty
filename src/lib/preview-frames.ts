// Decodes a preview stream's JPEG frames off-screen, so a view only ever swaps
// one finished picture for the next (an <img> can blank while it decodes).

export interface PreviewFrameDecoder {
	/** Queues a base64 JPEG; while one decodes, only the newest waits. */
	push(base64: string): void;
	/** Drops the frames still on their way. */
	stop(): void;
}

/** `onFrame` gets each decoded frame and owns it (call `close()` when done with it). */
export function createPreviewFrameDecoder(
	onFrame: (frame: ImageBitmap) => void
): PreviewFrameDecoder {
	let stopped = false;
	let decoding = false;
	let waiting: string | null = null;

	const decode = async (base64: string): Promise<void> => {
		decoding = true;
		try {
			const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
			const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
			if (stopped) bitmap.close();
			else onFrame(bitmap);
		} catch {
			// Not a picture: keep showing the last one.
		}
		decoding = false;
		const next = waiting;
		waiting = null;
		if (next !== null && !stopped) void decode(next);
	};

	return {
		push(base64) {
			if (stopped || !base64) return;
			if (decoding) waiting = base64;
			else void decode(base64);
		},
		stop() {
			stopped = true;
			waiting = null;
		}
	};
}
