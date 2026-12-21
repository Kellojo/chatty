/** How much audio each step of a loudness envelope covers. */
const STEP_S = 0.02;

/** How loud a clip is over time, relative to its loudest moment. */
export type LoudnessEnvelope = { at(seconds: number): number };

/** Measures decoded audio so its loudness can be looked up while it plays. */
export function loudnessEnvelope(samples: Float32Array, sampleRate: number): LoudnessEnvelope {
	const size = Math.max(1, Math.round(sampleRate * STEP_S));
	const steps = new Float32Array(Math.ceil(samples.length / size));
	let peak = 0;
	for (let i = 0; i < steps.length; i++) {
		const end = Math.min(samples.length, (i + 1) * size);
		let sum = 0;
		for (let j = i * size; j < end; j++) sum += samples[j] * samples[j];
		steps[i] = Math.sqrt(sum / (end - i * size));
		peak = Math.max(peak, steps[i]);
	}
	return { at: (seconds) => (peak > 0 ? (steps[Math.floor(seconds / STEP_S)] ?? 0) / peak : 0) };
}
