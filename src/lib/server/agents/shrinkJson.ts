/**
 * Structure-aware shrinking of JSON tool output, tried before a blind text cut.
 *
 * Two passes, both keeping every value a reader needs:
 *
 * 1. minify and drop empty fields (null, "", [], {}),
 * 2. write arrays of objects as a table: keys once in `columns`, one array per
 *    item in `rows`, and fields equal on every item once in `same_for_all`.
 *
 * jsonShrink.eval.ts checks that a small local model answers as well from these
 * encodings as from pretty-printed JSON.
 */

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

/** Arrays shorter than this stay as they are; a table saves nothing on one or two items. */
const MIN_TABLE_ROWS = 3;

function isObject(v: Json): v is JsonObject {
	return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isEmpty(v: Json): boolean {
	return (
		v === null ||
		v === '' ||
		(Array.isArray(v) && v.length === 0) ||
		(isObject(v) && Object.keys(v).length === 0)
	);
}

/** Removes null, "", [] and {} fields from objects, recursively. Array items stay put. */
export function dropEmpty(v: Json): Json {
	if (Array.isArray(v)) return v.map(dropEmpty);
	if (isObject(v)) {
		const out: JsonObject = {};
		for (const [k, x] of Object.entries(v)) {
			const shrunk = dropEmpty(x);
			if (!isEmpty(shrunk)) out[k] = shrunk;
		}
		return out;
	}
	return v;
}

function table(rows: JsonObject[]): JsonObject {
	const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))];
	const same: JsonObject = {};
	for (const c of columns) {
		if (!rows.every((r) => c in r)) continue;
		const first = JSON.stringify(rows[0][c]);
		if (rows.every((r) => JSON.stringify(r[c]) === first)) same[c] = rows[0][c];
	}
	const varying = columns.filter((c) => !(c in same));
	return {
		count: rows.length,
		same_for_all: same,
		columns: varying,
		rows: rows.map((r) => varying.map((c) => r[c] ?? null))
	};
}

/**
 * Rewrites arrays of objects (at any depth) as tables, where that is shorter.
 * Missing fields become null in a row.
 */
export function toColumnar(v: Json): Json {
	if (Array.isArray(v)) {
		const items = v.map(toColumnar);
		if (items.length < MIN_TABLE_ROWS || !items.every(isObject)) return items;
		const asTable = table(items as JsonObject[]);
		return JSON.stringify(asTable).length < JSON.stringify(items).length ? asTable : items;
	}
	if (isObject(v)) {
		const out: JsonObject = {};
		for (const [k, x] of Object.entries(v)) out[k] = toColumnar(x);
		return out;
	}
	return v;
}

function parseStructured(text: string): Json | undefined {
	const trimmed = text.trim();
	if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return undefined;
	try {
		return JSON.parse(trimmed) as Json;
	} catch {
		return undefined;
	}
}

/**
 * The shortest encoding of a JSON object or array, stopping at the first pass
 * that fits in `maxChars`. Null when `text` is not a JSON object or array.
 * The result can still exceed `maxChars`; the caller cuts it then.
 */
export function shrinkJson(text: string, maxChars: number): string | null {
	const value = parseStructured(text);
	if (value === undefined) return null;
	const minified = dropEmpty(value);
	const first = JSON.stringify(minified);
	if (first.length <= maxChars) return first;
	const columnar = JSON.stringify(toColumnar(minified));
	return columnar.length < first.length ? columnar : first;
}
