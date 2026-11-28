import { describe, expect, it } from 'vitest';
import {
	bestThreshold,
	PRIVACY_TEST_CASES,
	summarize,
	topScore,
	type PrivacyKind,
	type PrivacyTestResult
} from './privacy-self-test.js';

const KINDS: PrivacyKind[] = ['health', 'money', 'contact', 'birthdate', 'secrets'];

function result(isPrivate: boolean, score: number | null): PrivacyTestResult {
	return {
		text: `${isPrivate}-${score}-${Math.random()}`,
		private: isPrivate,
		kind: 'health',
		lang: 'en',
		scores: score === null ? null : { health: score, money: score / 2 }
	};
}

describe('privacy self-test cases', () => {
	it('has 100 distinct messages: 10 private and 10 harmless per kind, half German', () => {
		expect(PRIVACY_TEST_CASES).toHaveLength(100);
		expect(new Set(PRIVACY_TEST_CASES.map((c) => c.text)).size).toBe(100);
		for (const kind of KINDS) {
			for (const isPrivate of [true, false]) {
				const group = PRIVACY_TEST_CASES.filter((c) => c.kind === kind && c.private === isPrivate);
				expect(group, `${kind} ${isPrivate}`).toHaveLength(10);
				expect(group.filter((c) => c.lang === 'de')).toHaveLength(5);
			}
		}
	});
});

describe('scoring a run', () => {
	it("takes a case's highest answer, and none for a failed call", () => {
		expect(topScore(result(true, 0.8))).toEqual({ score: 0.8, question: 'health' });
		expect(topScore(result(true, null))).toBeNull();
	});

	it('counts catches, misses and false alarms at a threshold', () => {
		const results = [
			result(true, 0.9),
			result(true, 0.7),
			result(true, 0.3),
			result(false, 0.65),
			result(false, 0.1),
			result(false, null)
		];
		const s = summarize(results, 0.6);
		expect(s).toMatchObject({ caught: 2, missed: 1, falseAlarms: 1, passed: 1, failed: 1 });
		expect(s.precision).toBeCloseTo(2 / 3);
		expect(s.recall).toBeCloseTo(2 / 3);
		expect(s.f1).toBeCloseTo(2 / 3);
		expect(summarize(results, 0.95)).toMatchObject({ caught: 0, precision: 0, f1: 0 });
	});

	it('finds the best threshold, preferring the one in use on a tie', () => {
		const separable = [result(true, 0.9), result(true, 0.8), result(false, 0.4)];
		expect(bestThreshold(separable, 0.6)).toMatchObject({ threshold: 0.6, f1: 1 });
		const tight = [result(true, 0.5), result(false, 0.3)];
		expect(bestThreshold(tight, 0.6)).toMatchObject({ threshold: 0.5, f1: 1 });
		expect(bestThreshold([], 0.6)).toMatchObject({ threshold: 0.6, f1: 0 });
	});
});
