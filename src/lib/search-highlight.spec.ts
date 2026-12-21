import { describe, expect, it } from 'vitest';
import { highlightTerms, queryTerms } from './search-highlight.js';

describe('highlightTerms', () => {
	it('marks whole words that start with a query term', () => {
		expect(highlightTerms('Voice Mode Orb Redesign', queryTerms('voic'))).toEqual([
			{ text: 'Voice', hit: true },
			{ text: ' Mode Orb Redesign', hit: false }
		]);
	});

	it('marks every term, ignoring case and accents', () => {
		expect(highlightTerms('Café orb, Voice', queryTerms('cafe VOICE orb'))).toEqual([
			{ text: 'Café', hit: true },
			{ text: ' ', hit: false },
			{ text: 'orb', hit: true },
			{ text: ', ', hit: false },
			{ text: 'Voice', hit: true }
		]);
	});

	it('leaves words that only contain a term unmarked', () => {
		expect(highlightTerms('Invoice', queryTerms('voice'))).toEqual([
			{ text: 'Invoice', hit: false }
		]);
	});

	it('returns the text unmarked when there are no terms', () => {
		expect(highlightTerms('Hello', queryTerms('  '))).toEqual([{ text: 'Hello', hit: false }]);
	});
});
