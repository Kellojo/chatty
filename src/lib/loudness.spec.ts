import { describe, expect, it } from 'vitest';
import { loudnessEnvelope } from './loudness.js';

describe('loudnessEnvelope', () => {
	it('follows loud and quiet stretches, relative to the loudest', () => {
		// 1 s at 1 kHz: silent, then half as loud, then loudest.
		const samples = Float32Array.from(
			{ length: 900 },
			(_, i) => [0, 0.1, 0.2][Math.floor(i / 300)]
		);
		const envelope = loudnessEnvelope(samples, 1000);
		expect(envelope.at(0.1)).toBe(0);
		expect(envelope.at(0.45)).toBeCloseTo(0.5);
		expect(envelope.at(0.8)).toBeCloseTo(1);
		expect(envelope.at(5)).toBe(0);
	});

	it('is silent for silence', () => {
		expect(loudnessEnvelope(new Float32Array(100), 1000).at(0)).toBe(0);
		expect(loudnessEnvelope(new Float32Array(0), 1000).at(0)).toBe(0);
	});
});
