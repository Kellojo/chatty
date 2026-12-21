/** A run of text in a search result, marked when it matched the query. */
export interface HighlightSegment {
	text: string;
	hit: boolean;
}

/** Why a chat matched in its messages: one snippet, and how many messages matched. */
export interface SearchMatch {
	/** Who wrote the snippet's message. */
	role: string;
	snippet: HighlightSegment[];
	count: number;
}

/** The word characters search indexes (the FTS tokenizer's unicode61 set). */
const WORD = /[\p{L}\p{N}\p{M}_]+/gu;

function fold(word: string): string {
	return word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** The query's words, folded like the search folds them (case and accents). */
export function queryTerms(query: string): string[] {
	return [...new Set((query.match(WORD) ?? []).map(fold))];
}

/**
 * Splits text into segments, marking each whole word that starts with a query
 * term, the way search prefix-matches ("voic" marks all of "Voice").
 */
export function highlightTerms(text: string, terms: string[]): HighlightSegment[] {
	const segments: HighlightSegment[] = [];
	const push = (part: string, hit: boolean) => {
		if (!part) return;
		const last = segments.at(-1);
		if (last && last.hit === hit) last.text += part;
		else segments.push({ text: part, hit });
	};
	let at = 0;
	if (terms.length > 0) {
		for (const match of text.matchAll(WORD)) {
			const word = fold(match[0]);
			if (!terms.some((term) => word.startsWith(term))) continue;
			push(text.slice(at, match.index), false);
			push(match[0], true);
			at = match.index + match[0].length;
		}
	}
	push(text.slice(at), false);
	return segments;
}
