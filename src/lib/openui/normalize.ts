/**
 * Repairs the OpenUI Lang slips small models make, on the source text, before
 * it is parsed (`components/openui/openui-renderer.svelte`). Server-free.
 *
 * - Named arguments, `Row([a], gap="lg")`, `Text("Hi", tone: "muted")` or
 *   `Row([a], "gap": "sm")`: the value moves to that parameter's position,
 *   skipped optional ones `null` (which lang-core treats as absent).
 * - `@Round(@Format(x, …), d)`, which rounds a string to 0, becomes
 *   `@Format(@Round(x, d), …)`.
 * - Components where a list of them belongs: `Row(a, b, c)` becomes
 *   `Row([a, b, c])`, `Card(list, "Steps")` becomes `Card([list], "Steps")`
 *   when `list = List(...)`.
 * - `""` or any other value an optional choice doesn't take, `Row(xs, "", "")`
 *   or `Col([a], "Party prep")`, becomes `null`; a number for a `Gap`,
 *   `Col([a], 16)`, the size closest to it (`"md"`).
 * - A fence that is one bare component call, `Links([...])`, gets `root = `;
 *   one beside a root, `Celebration($won)` on its own line, joins the root's list.
 * - Table rows passed one argument each, `Table(cols, ["a", 1], ["b", 2])`,
 *   become one list of rows.
 * - A triple-quoted string, `HtmlView("""<style>…""")`, becomes a plain one
 *   (newlines escaped, then added back after it).
 *
 * Across statements, whole names outside strings and comments are renamed:
 * - A `$variable` holding a computed value, `$r = $rate / 12` (lang-core works
 *   a `$` default out once, so it would never follow `$rate`), or a component,
 *   `$week1 = Card(...)`, becomes a plain name, `r` (`r_2` when `r` is
 *   taken), uses included. One a control writes (`Slider($r, …)`,
 *   `@Set($r, …)`) stays state.
 * - A bare name only declared as state, `dietNote` beside `$dietNote = ""`,
 *   gets its `$`, unless a string names it (it may be an `@Each` variable).
 * - Every `root =` but the last (the one lang-core renders) is commented out,
 *   so problems aren't shown against a statement that isn't rendered.
 *
 * Only calls of the library's components with every bracket closed are
 * touched; everything else (functions, strings, comments, a call still
 * streaming in) is copied as is. Newlines a rewrite drops are added back
 * before the call's `)`, so later lines keep their line numbers.
 */
import type { LibraryJSONSchema } from '@openuidev/lang-core';

interface ParamSpec {
	name: string;
	/** An array of components (`children`, List's `items`): where a lone component gets wrapped. */
	componentArray: boolean;
	/** The fixed strings of an optional parameter limited to them: where any other literal means absent. */
	optionalChoice?: string[];
	/** Typed `Gap` ("sm" | "md" | "lg"): where a pixel number maps to a size. */
	gap: boolean;
	/** An array of arrays (Table's `rows`): where rows passed one argument each are joined. */
	rowArray: boolean;
}

type Specs = Map<string, ParamSpec[]>;

const compiled = new WeakMap<LibraryJSONSchema, Specs>();

const refName = (s: unknown): string | undefined => {
	const ref = (s as { $ref?: unknown } | null)?.$ref;
	return typeof ref === 'string' ? ref.slice(ref.lastIndexOf('/') + 1) : undefined;
};

/** Each component's parameters in signature order, from the library's JSON schema. */
function specsOf(schema: LibraryJSONSchema): Specs {
	let specs = compiled.get(schema);
	if (specs) return specs;
	const defs = (schema.$defs ?? {}) as Record<string, unknown>;
	const components = new Set(Object.keys(schema.properties ?? {}));
	const isComponentRef = (s: unknown): boolean => {
		const name = refName(s);
		return name === 'Component' || (name !== undefined && components.has(name));
	};
	/** The strings a parameter is limited to (`enum`, through `$ref`s and `anyOf`), else undefined. */
	const choices = (s: unknown, depth = 0): string[] | undefined => {
		if (depth > 4) return undefined;
		const ref = refName(s);
		if (ref !== undefined) return choices(defs[ref], depth + 1);
		const { enum: values, anyOf } = (s ?? {}) as { enum?: unknown; anyOf?: unknown };
		if (Array.isArray(values))
			return values.every((v) => typeof v === 'string') ? values : undefined;
		if (!Array.isArray(anyOf) || anyOf.length === 0) return undefined;
		const all = anyOf.map((a) => choices(a, depth + 1));
		return all.every((a) => a !== undefined) ? all.flat() : undefined;
	};
	const gapValues = choices(defs.Gap);
	const isGap = (values: string[]) =>
		!!gapValues && values.length === gapValues.length && values.every((v) => gapValues.includes(v));
	specs = new Map();
	for (const name of components) {
		const def = defs[name] as { properties?: Record<string, unknown>; required?: unknown };
		const required: unknown[] = Array.isArray(def?.required) ? def.required : [];
		specs.set(
			name,
			Object.entries(def?.properties ?? {}).map(([param, s]) => {
				const { type, items } = (s ?? {}) as {
					type?: unknown;
					items?: { type?: unknown; anyOf?: unknown[] };
				};
				const componentArray =
					type === 'array' && (isComponentRef(items) || (items?.anyOf ?? []).some(isComponentRef));
				const values = choices(s);
				return {
					name: param,
					componentArray,
					optionalChoice:
						values && !values.includes('') && !required.includes(param) ? values : undefined,
					gap: !!values && isGap(values),
					rowArray: type === 'array' && items?.type === 'array'
				};
			})
		);
	}
	compiled.set(schema, specs);
	return specs;
}

const CLOSERS: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
const IDENT = /[A-Za-z0-9_$]/;
const IDENT_START = /[A-Za-z_$@]/;

/** The index after the string starting at `i` (its quote), or the end when it never closes. */
function skipString(src: string, i: number): number {
	const quote = src[i];
	for (let j = i + 1; j < src.length; j++) {
		if (src[j] === '\\') j++;
		else if (src[j] === quote) return j + 1;
	}
	return src.length;
}

/** Whether a comment (`//` or `#`, to the end of the line) starts at `i`. */
const isComment = (src: string, i: number) =>
	src[i] === '#' || (src[i] === '/' && src[i + 1] === '/');

const lineEnd = (src: string, i: number) => {
	const end = src.indexOf('\n', i);
	return end < 0 ? src.length : end;
};

/** The index of the bracket closing the one at `open`, or -1 when it never closes. */
function matchingClose(src: string, open: number): number {
	const stack: string[] = [];
	for (let i = open; i < src.length; i++) {
		const c = src[i];
		if (c === '"' || c === "'") i = skipString(src, i) - 1;
		else if (isComment(src, i)) i = lineEnd(src, i) - 1;
		else if (CLOSERS[c]) stack.push(CLOSERS[c]);
		else if (c === ')' || c === ']' || c === '}') {
			if (stack.pop() !== c) return -1;
			if (stack.length === 0) return i;
		}
	}
	return -1;
}

/** The component a whole expression is a single call of, e.g. `List([...])`; else undefined. */
function componentCall(expr: string, specs: Specs): string | undefined {
	const m = /^([A-Z][A-Za-z0-9_]*)[ \t]*\(/.exec(expr);
	if (!m || !specs.has(m[1])) return undefined;
	return matchingClose(expr, m[0].length - 1) === expr.length - 1 ? m[1] : undefined;
}

/**
 * The source with string contents and comments blanked to spaces (quotes and
 * newlines kept), so it has the same length and structure; and the strings' contents.
 */
function mask(src: string): { masked: string; strings: Set<string> } {
	const blank = (s: string) => s.replace(/[^\n]/g, ' ');
	const strings = new Set<string>();
	let masked = '';
	for (let i = 0; i < src.length;) {
		const c = src[i];
		if (c === '"' || c === "'") {
			let end = i + 1;
			while (end < src.length && src[end] !== c) end += src[end] === '\\' ? 2 : 1;
			const body = src.slice(i + 1, end);
			strings.add(body);
			masked += c + blank(body) + (end < src.length ? c : '');
			i = end + 1;
		} else if (isComment(src, i)) {
			const end = lineEnd(src, i);
			masked += blank(src.slice(i, end));
			i = end;
		} else {
			masked += c;
			i++;
		}
	}
	return { masked, strings };
}

/** Each statement's `[start, end)` in a masked source: they end at a newline outside brackets. */
function statementRanges(masked: string): [number, number][] {
	const ranges: [number, number][] = [];
	let depth = 0;
	let start = 0;
	for (let i = 0; i < masked.length; i++) {
		const c = masked[i];
		if (CLOSERS[c]) depth++;
		else if (c === ')' || c === ']' || c === '}') depth = Math.max(0, depth - 1);
		else if (c === '\n' && depth === 0) {
			ranges.push([start, i]);
			start = i + 1;
		}
	}
	ranges.push([start, masked.length]);
	return ranges;
}

const ASSIGNMENT = /^\s*(\$?[A-Za-z_][A-Za-z0-9_]*)\s*=(?!=)\s*/;

interface Statement {
	name: string;
	/** Where its line starts, where the name starts and where it ends in the source. */
	start: number;
	at: number;
	end: number;
	/** The value, masked and trimmed. */
	value: string;
}

/** The assignments of a masked source, in order. */
function statementsOf(masked: string): Statement[] {
	return statementRanges(masked).flatMap(([start, end]) => {
		const text = masked.slice(start, end);
		const m = ASSIGNMENT.exec(text);
		if (!m) return [];
		const at = start + m[0].indexOf(m[1]);
		return [{ name: m[1], start, at, end, value: text.slice(m[0].length).trim() }];
	});
}

/**
 * Component calls on a line of their own beside a root, `Links([...])` or
 * `Celebration($won)` (lang-core drops them), moved to the end of the root's
 * list; their lines stay, empty.
 */
function adoptBareCalls(src: string, specs: Specs): string {
	const { masked } = mask(src);
	const bare = statementRanges(masked).filter(([start, end]) => {
		const text = masked.slice(start, end);
		return !ASSIGNMENT.test(text) && componentCall(text.trim(), specs) !== undefined;
	});
	const root = statementsOf(masked)
		.filter((s) => s.name === 'root')
		.at(-1);
	const rootCall = root && componentCall(root.value, specs);
	if (!bare.length || !root || !rootCall || !specs.get(rootCall)?.[0]?.componentArray) return src;
	const open = masked.indexOf('(', root.at);
	let list = open + 1;
	while (masked[list] === ' ' || masked[list] === '\t') list++;
	const close = masked[list] === '[' ? matchingClose(masked, list) : -1;
	if (close < 0) return src;
	const calls = bare.map(([start, end]) => src.slice(start, end).trim()).join(', ');
	const empty = masked.slice(list + 1, close).trim() === '';
	let out = src.slice(0, close) + (empty ? calls : `, ${calls}`) + src.slice(close);
	// Later lines first, so earlier offsets hold; all of them come after the root's list or before it.
	for (const [start, end] of [...bare].reverse()) {
		const shift = start > close ? calls.length + (empty ? 0 : 2) : 0;
		out =
			out.slice(0, start + shift) +
			'\n'.repeat(newlines(src.slice(start, end))) +
			out.slice(end + shift);
	}
	return out;
}

/** Statements whose value is a single component call: `list = List([...])`. */
function componentStatements(src: string, specs: Specs): Set<string> {
	const names = new Set<string>();
	for (const { name, value } of statementsOf(mask(src).masked))
		if (!name.startsWith('$') && componentCall(value, specs)) names.add(name);
	return names;
}

/**
 * Whether a masked value is a literal: a number, string, `true`, `false`,
 * `null`, or an array or object of them. What lang-core takes as a `$` default.
 */
function isLiteral(value: string): boolean {
	let i = 0;
	const space = () => {
		while (/\s/.test(value[i] ?? '')) i++;
	};
	const eat = (c: string) => {
		space();
		if (value[i] !== c) return false;
		i++;
		return true;
	};
	const items = (close: string, item: () => boolean): boolean => {
		if (eat(close)) return true;
		do {
			if (eat(close)) return true; // a trailing comma
			if (!item()) return false;
		} while (eat(','));
		return eat(close);
	};
	const literal = (): boolean => {
		space();
		const c = value[i];
		if (c === '"' || c === "'") {
			const end = value.indexOf(c, i + 1);
			if (end < 0) return false;
			i = end + 1;
			return true;
		}
		if (c === '[' || c === '{') i++;
		if (c === '[') return items(']', literal);
		if (c === '{')
			return items('}', () => {
				space();
				const key = /^(?:[A-Za-z_$][A-Za-z0-9_$]*|"[^"]*"|'[^']*')/.exec(value.slice(i));
				if (!key) return false;
				i += key[0].length;
				return eat(':') && literal();
			});
		const m = /^(?:-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|true|false|null)(?![A-Za-z0-9_$])/.exec(
			value.slice(i)
		);
		if (!m) return false;
		i += m[0].length;
		return true;
	};
	if (!literal()) return false;
	space();
	return i === value.length;
}

/** Whether a masked value has every bracket and string closed (not still streaming in). */
function isClosed(value: string): boolean {
	let depth = 0;
	for (const c of value) {
		if (CLOSERS[c]) depth++;
		else if (c === ')' || c === ']' || c === '}') depth--;
		if (depth < 0) return false;
	}
	const even = (quote: string) => (value.split(quote).length - 1) % 2 === 0;
	return depth === 0 && even('"') && even("'");
}

/**
 * The `$variables` controls write: the first argument of a component
 * (`Slider($rate, …)`) or `@Set`, and every argument of `@Reset`.
 */
function boundState(masked: string, specs: Specs): Set<string> {
	const bound = new Set<string>();
	const firstArgs =
		/(?<![A-Za-z0-9_$@.])(@?[A-Z][A-Za-z0-9_]*)[ \t]*\(\s*(\$[A-Za-z_]\w*)\s*(?=[,)])/g;
	for (const [, callee, name] of masked.matchAll(firstArgs))
		if (callee === '@Set' || specs.has(callee)) bound.add(name);
	for (const [, args] of masked.matchAll(/@Reset[ \t]*\(([^)]*)\)/g))
		for (const [name] of args.matchAll(/\$[A-Za-z_]\w*/g)) bound.add(name);
	return bound;
}

const WORD = /(?<![A-Za-z0-9_$@.])\$?[A-Za-z_][A-Za-z0-9_]*/g;

/** Whether the bare word at `[start, end)` of a masked source reads a value (not a call, key or assignment). */
function isReference(masked: string, start: number, end: number): boolean {
	const after = /^\s*(.)(.?)/.exec(masked.slice(end, end + 64));
	const before = /(\S)\s*$/.exec(masked.slice(Math.max(0, start - 64), start))?.[1];
	if (after?.[1] === '(') return false;
	if (after?.[1] === '=' && after[2] !== '=') return false;
	if (after?.[1] === ':' && (before === '{' || before === ',')) return false;
	return true;
}

/**
 * Names fixed across statements: computed values and components declared as
 * `$state`, bare uses of a `$state`, and every `root` but the last. Only
 * whole words outside strings and comments change, so lines stay put.
 */
function repairNames(src: string, specs: Specs): string {
	const { masked, strings } = mask(src);
	const statements = statementsOf(masked);
	const defined = new Set(statements.map((s) => s.name));
	const edits = new Map<number, [end: number, text: string]>();

	// lang-core renders the last `root`; issues would point at the first. Commented
	// out rather than renamed, which would leave an orphan statement.
	const dropped = statements.filter((s) => s.name === 'root').slice(0, -1);
	for (const { start, end } of dropped)
		for (let i = start; i < end; i = masked.indexOf('\n', i) + 1 || end)
			if (masked[i] !== '\n') edits.set(i, [i, '// ']);
	const isDropped = (i: number) => dropped.some((s) => s.start <= i && i < s.end);

	// `$r = $rate / 12` is worked out once; `$card = Card(…)` is no state.
	// A word some string holds may be an @Each variable: never taken.
	// A plain name already taken (`r = Slider(…)`) gets a fresh one, `r_2`.
	const bound = boundState(masked, specs);
	const words = new Set(Array.from(masked.matchAll(WORD), (m) => m[0]));
	const unstate = new Map<string, string>();
	for (const { name, value } of statements) {
		if (!name.startsWith('$')) continue;
		if (!isClosed(value) || /^[A-Za-z_]\w*$|^$/.test(value) || isLiteral(value)) continue;
		if (!componentCall(value, specs) && bound.has(name)) continue;
		let plain = name.slice(1);
		const taken = (n: string) => defined.has(n) || strings.has(n);
		if (taken(plain)) {
			let k = 2;
			while (taken(`${plain}_${k}`) || words.has(`${plain}_${k}`)) k++;
			plain = `${plain}_${k}`;
		}
		defined.add(plain);
		unstate.set(name, plain);
	}
	const state = new Set(
		statements.filter((s) => s.name.startsWith('$') && !unstate.has(s.name)).map((s) => s.name)
	);

	for (const { 0: word, index: at } of masked.matchAll(WORD)) {
		const end = at + word.length;
		if (isDropped(at)) continue;
		const plain = unstate.get(word);
		if (plain !== undefined) edits.set(at, [end, plain]);
		// `dietNote` where only `$dietNote` is declared.
		else if (
			state.has(`$${word}`) &&
			!defined.has(word) &&
			!strings.has(word) &&
			isReference(masked, at, end)
		)
			edits.set(at, [end, `$${word}`]);
	}
	if (edits.size === 0) return src;
	let out = '';
	let last = 0;
	for (const [at, [end, text]] of [...edits].sort(([a], [b]) => a - b)) {
		out += src.slice(last, at) + text;
		last = end;
	}
	return out + src.slice(last);
}

// `gap="lg"`, `gap: "lg"` or `"gap": "lg"`.
const NAMED =
	/^(?:([A-Za-z_][A-Za-z0-9_]*)\s*(?::|=(?!=))|(["'])([A-Za-z_][A-Za-z0-9_]*)\2\s*:)\s*(?=\S)/;

class Normalizer {
	constructor(
		private readonly src: string,
		private readonly specs: Specs,
		private readonly refs: Set<string>
	) {}

	/** A component call, or a bare name of a statement that is one. */
	private isComponent(arg: string): boolean {
		return this.refs.has(arg) || componentCall(arg, this.specs) !== undefined;
	}

	/**
	 * Copies the source from `i`, rewriting component calls, until one of
	 * `stops` outside brackets (or the end). Returns the text and where it stopped.
	 */
	expr(i: number, stops: string): [string, number] {
		const { src } = this;
		let out = '';
		while (i < src.length) {
			const c = src[i];
			if (stops.includes(c)) break;
			if (c === '"' || c === "'" || isComment(src, i)) {
				const end = isComment(src, i) ? lineEnd(src, i) : skipString(src, i);
				out += src.slice(i, end);
				i = end;
			} else if (IDENT_START.test(c) && !IDENT.test(src[i - 1] ?? '')) {
				let end = i + 1;
				while (end < src.length && IDENT.test(src[end])) end++;
				const name = src.slice(i, end);
				let paren = end;
				while (src[paren] === ' ' || src[paren] === '\t') paren++;
				if (src[paren] !== '(') {
					out += name;
					i = end;
					continue;
				}
				const [args, closed, after] = this.list(paren + 1, ')');
				const params = this.specs.get(name);
				const fixed = closed && params ? fixCall(args, params, (a) => this.isComponent(a)) : null;
				const swapped = closed && name === '@Round' ? roundFormatted(args) : null;
				out += fixed
					? `${name}(${fixed})`
					: (swapped ?? `${src.slice(i, paren)}(${args.join(',')}${closed ? ')' : ''}`);
				i = after;
			} else if (CLOSERS[c]) {
				const [items, closed, after] = this.list(i + 1, CLOSERS[c]);
				out += c + items.join(',') + (closed ? CLOSERS[c] : '');
				i = after;
			} else {
				out += c;
				i++;
			}
		}
		return [out, i];
	}

	/** The comma-separated items up to `closer`, each rewritten; whether it closed; the index after. */
	private list(i: number, closer: string): [string[], boolean, number] {
		const items: string[] = [];
		for (;;) {
			const [item, end] = this.expr(i, ',)]}');
			items.push(item);
			const c = this.src[end];
			if (c === ',') i = end + 1;
			else if (c === closer) return [items, true, end + 1];
			// The end, or a mismatched bracket the caller copies.
			else return [items, false, end];
		}
	}
}

/**
 * The repaired argument list of a complete component call (without its
 * parentheses), or null when nothing needs repairing. `args` are the raw
 * comma-separated pieces, whitespace included.
 */
function fixCall(
	args: string[],
	params: ParamSpec[],
	isComponent: (arg: string) => boolean
): string | null {
	const cores = args.map((a) => a.trim());
	if (cores.length === 1 && cores[0] === '') return null;
	if (cores.includes('')) return null;
	let changed = false;

	const positional: string[] = [];
	const named: { index: number; value: string; raw: string }[] = [];
	for (const core of cores) {
		const m = NAMED.exec(core);
		const index = m ? params.findIndex((p) => p.name === (m[1] ?? m[3])) : -1;
		if (m && index >= 0) named.push({ index, value: core.slice(m[0].length), raw: core });
		else positional.push(core);
	}

	// `Row(a, b, c)`: the leading components are the first parameter's list.
	if (params[0]?.componentArray) {
		let n = 0;
		while (n < positional.length && isComponent(positional[n])) n++;
		if (n > 0) {
			positional.splice(0, n, `[${positional.slice(0, n).join(', ')}]`);
			changed = true;
		}
	}

	// `Table(cols, ["a", 1], ["b", 2])`: more arguments than parameters, the rows one each.
	const rows = params.findIndex((p) => p.rowArray);
	if (rows >= 0 && positional.length > params.length) {
		const last = positional.length - (params.length - rows - 1);
		let end = rows;
		while (end < last && isRow(positional[end])) end++;
		if (end - rows > 1) {
			positional.splice(rows, end - rows, `[${positional.slice(rows, end).join(', ')}]`);
			changed = true;
		}
	}

	const slots: (string | undefined)[] = [...positional];
	const leftover: string[] = [];
	for (const { index, value, raw } of named) {
		// Its position is taken by a positional argument: leave it for the parser to report.
		if (slots[index] !== undefined) leftover.push(raw);
		else {
			slots[index] = value;
			changed = true;
		}
	}

	slots.forEach((slot, i) => {
		const param = params[i];
		if (slot === undefined || !param) return;
		let fixed: string | undefined;
		// A lone component where a list of them belongs: `Card(list)` → `Card([list])`.
		if (param.componentArray && isComponent(slot)) fixed = `[${slot}]`;
		// `Col([a], 16)`: pixels where a gap size belongs.
		else if (param.gap && NUMBER.test(slot)) fixed = gapSize(Number(slot));
		// `Row(xs, "")`, `Col([a], "Party prep")`, `Text(t, 2)`: a value the choice doesn't take means none.
		else if (param.optionalChoice && isOtherLiteral(slot, param.optionalChoice)) fixed = 'null';
		if (fixed !== undefined) {
			slots[i] = fixed;
			changed = true;
		}
	});
	if (!changed) return null;

	const result = [...Array.from(slots, (s) => s ?? 'null'), ...leftover].join(', ');
	const lost = newlines(args.join(',')) - newlines(result);
	return result + '\n'.repeat(Math.max(0, lost));
}

const newlines = (s: string) => s.split('\n').length - 1;

/** Whether an argument is one row: an array literal whose items aren't arrays. */
const isRow = (arg: string) => /^\[\s*[^\s[\]]/.test(arg) && arg.endsWith(']');

const TRIPLE_QUOTED = /"""([\s\S]*?)"""|'''([\s\S]*?)'''/g;

/** Triple-quoted strings as plain ones, each followed by the newlines it held so lines stay put. */
function untripleQuote(source: string): string {
	if (!source.includes('"""') && !source.includes("'''")) return source;
	return source.replace(TRIPLE_QUOTED, (_, dq?: string, sq?: string) => {
		const raw = dq ?? sq ?? '';
		return JSON.stringify(raw.replace(/^\n/, '')) + '\n'.repeat(newlines(raw));
	});
}

/** The top-level comma-separated pieces of an argument list, as written. */
function splitArgs(text: string): string[] {
	const { masked } = mask(text);
	const parts: string[] = [];
	let depth = 0;
	let start = 0;
	for (let i = 0; i < masked.length; i++) {
		const c = masked[i];
		if (CLOSERS[c]) depth++;
		else if (c === ')' || c === ']' || c === '}') depth--;
		else if (c === ',' && depth === 0) {
			parts.push(text.slice(start, i));
			start = i + 1;
		}
	}
	return [...parts, text.slice(start)];
}

/**
 * `@Round(@Format(x, …), d)` rounds a formatted string (to 0): the call's
 * arguments swapped to `@Format(@Round(x, d), …)`, or null when it isn't that shape.
 */
function roundFormatted(args: string[]): string | null {
	if (args.length !== 2 || args[1].trim() === '') return null;
	const format = args[0].trim();
	const open = /^@Format[ \t]*\(/.exec(format);
	if (!open || matchingClose(format, open[0].length - 1) !== format.length - 1) return null;
	const [value, ...rest] = splitArgs(format.slice(open[0].length, -1));
	if (value.trim() === '') return null;
	const round = `@Round(${value.trim()}, ${args[1].trim()})`;
	const result = `@Format(${round}${rest.map((a) => `,${a}`).join('')}`;
	const lost = newlines(args.join(',')) - newlines(result);
	return `${result}${'\n'.repeat(Math.max(0, lost))})`;
}

const NUMBER = /^-?(?:\d+\.?\d*|\.\d+)$/;
const STRING = /^"([^"\\]*)"$|^'([^'\\]*)'$/;

/** Whether an argument is a string or number literal that isn't one of `choices`. */
function isOtherLiteral(arg: string, choices: string[]): boolean {
	if (NUMBER.test(arg)) return true;
	const m = STRING.exec(arg);
	return !!m && !choices.includes(m[1] ?? m[2]);
}

/** The gap size for a gap in pixels: up to 8 small, up to 16 medium, more large. */
const gapSize = (px: number) => (px <= 8 ? '"sm"' : px <= 16 ? '"md"' : '"lg"');

/**
 * The program with named arguments put in position and lone components
 * wrapped in the lists their parameters expect, against this library schema
 * (`library.toJSONSchema()`). Returns `source` itself when nothing applies;
 * never throws.
 */
/** No statement at all, just a component call (`Links([...])`): lang-core would render nothing. */
function isBareCall(source: string, specs: Specs): boolean {
	const name = /^\s*([A-Z][A-Za-z0-9_]*)[ \t]*\(/.exec(source)?.[1];
	return name !== undefined && specs.has(name) && !/^\s*\$?[A-Za-z_]\w*\s*=(?!=)/m.test(source);
}

export function normalizeOpenUI(source: string, schema: LibraryJSONSchema): string {
	// Nothing to repair without a call of a capitalised name.
	if (!/[A-Z][A-Za-z0-9_]*[ \t]*\(/.test(source)) return source;
	try {
		const specs = specsOf(schema);
		const named = repairNames(adoptBareCalls(untripleQuote(source), specs), specs);
		const normalizer = new Normalizer(named, specs, componentStatements(named, specs));
		const [repaired] = normalizer.expr(0, '');
		const out = isBareCall(repaired, specs) ? `root = ${repaired.trimStart()}` : repaired;
		return out === source ? source : out;
	} catch {
		return source;
	}
}
