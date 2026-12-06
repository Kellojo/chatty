/**
 * One sample call per function, evaluated live in the Interactive UI gallery
 * (see `gallery.ts`), plus lang-core's own builtins, which the library's spec
 * doesn't list. `gallery.spec.ts` evaluates every sample.
 */

/** lang-core's builtin functions (always available), as its prompt writes them. */
export interface BuiltinFunction {
	name: string;
	signature: string;
	description: string;
	/** Named in the prompt's syntax rules (every tier); the rest work but aren't taught. */
	taught: boolean;
}

export const LANG_CORE_BUILTINS: BuiltinFunction[] = [
	{
		name: 'Each',
		signature: 'Each(array, varName, template)',
		description: 'renders the template per item; write it inline',
		taught: true
	},
	{ name: 'Count', signature: 'Count(array: any[])', description: 'array length', taught: true },
	{ name: 'Sum', signature: 'Sum(numbers: number[])', description: '', taught: true },
	{ name: 'Avg', signature: 'Avg(numbers: number[])', description: '', taught: true },
	{ name: 'Min', signature: 'Min(numbers: number[])', description: '', taught: true },
	{ name: 'Max', signature: 'Max(numbers: number[])', description: '', taught: true },
	{
		name: 'Round',
		signature: 'Round(number: number|number[], decimals?: number)',
		description: 'decimals default 0',
		taught: true
	},
	{
		name: 'Sort',
		signature: 'Sort(array: any[], field, direction?: "asc"|"desc")',
		description: '',
		taught: true
	},
	{
		name: 'Filter',
		signature:
			'Filter(array: any[], field, operator: "=="|"!="|">"|"<"|">="|"<="|"contains", value: any)',
		description: '',
		taught: true
	},
	{ name: 'First', signature: 'First(array: any[])', description: 'first item', taught: false },
	{ name: 'Last', signature: 'Last(array: any[])', description: 'last item', taught: false },
	{ name: 'Abs', signature: 'Abs(number: number|number[])', description: '', taught: false },
	{ name: 'Floor', signature: 'Floor(number: number|number[])', description: '', taught: false },
	{ name: 'Ceil', signature: 'Ceil(number: number|number[])', description: '', taught: false }
];

const PEOPLE = '[{name: "Ana", score: 91}, {name: "Ben", score: 78}, {name: "Cy", score: 85}]';

/** A sample expression per function name. `Tool` is built from the gallery's fake tool calls. */
export const FUNCTION_EXAMPLES: Record<string, string> = {
	// lang-core builtins
	Each: '@Each([1, 2, 3], "n", n * 10)',
	Count: '@Count(["a", "b", "c"])',
	Sum: '@Sum([12.5, 30, 7.5])',
	Avg: '@Avg([4, 8, 9])',
	Min: '@Min([7, 3, 9])',
	Max: '@Max([7, 3, 9])',
	Round: '@Round(3.14159, 2)',
	Sort: `@Sort(${PEOPLE}, "score", "desc").name`,
	Filter: `@Filter(${PEOPLE}, "score", ">", 80).name`,
	First: '@First(["red", "green", "blue"])',
	Last: '@Last(["red", "green", "blue"])',
	Abs: '@Abs(-42)',
	Floor: '@Floor(4.8)',
	Ceil: '@Ceil(4.2)',
	// Math
	Pow: '@Pow(1.05, 10)',
	Sqrt: '@Sqrt(144)',
	Clamp: '@Clamp(140, 0, 100)',
	Percent: '@Percent(18, 24)',
	Lerp: '@Lerp(10, 20, 0.25)',
	Change: '@Change(132, 120)',
	Convert: '@Convert(10, "km", "mi")',
	Payment: '@Payment(250000, 0.4, 360)',
	Allocate: '@Allocate(100, [1, 1, 1])',
	MixColor: '@MixColor("#ef4444", "#3b82f6", 0.5)',
	// Text
	Format: '@Format(1234.5, 2, "currency", "EUR")',
	Join: '@Join(["tea", "coffee", "juice"], " · ")',
	Plural: '@Plural(3, "guest")',
	Pad: '@Pad(7, 2)',
	Upper: '@Upper("hello")',
	Lower: '@Lower("HELLO")',
	Trim: '@Trim("   spaced out   ")',
	Capitalize: '@Capitalize("new york city")',
	Split: '@Split("milk, eggs,, bread")',
	Replace: '@Replace("2026-12-05", "-", "/")',
	Duration: '@Duration(4800)',
	Default: '@Default(null, "n/a")',
	// Lists
	Range: '@Range(0, 10, 2)',
	Append: '@Append([1, 2], 3)',
	Prepend: '@Prepend([2, 3], 1)',
	Concat: '@Concat([1, 2], [3, 4])',
	Remove: `@Remove(${PEOPLE}, "name", "Ben").name`,
	RemoveAt: '@RemoveAt(["a", "b", "c"], -1)',
	Update: '@Update([{id: 1, done: false}, {id: 2, done: false}], "id", 2, "done", true)',
	Toggle: '@Toggle(["mon", "wed"], "wed")',
	Includes: '@Includes(["a", "b"], "b")',
	Find: `@Find(${PEOPLE}, "name", "Cy")`,
	IndexOf: '@IndexOf(["x", "y", "z"], "z")',
	Take: '@Take([1, 2, 3, 4, 5], -2)',
	Slice: '@Slice("openui-lang", 0, 6)',
	Unique: '@Unique([1, 1, 2, 3, 3])',
	Reverse: '@Reverse([1, 2, 3])',
	Flatten: '@Flatten([[1, 2], [3], [4, 5]])',
	Chunk: '@Chunk([1, 2, 3, 4, 5], 2)',
	// Dates
	FormatDate: '@FormatDate("2026-12-05", "long")',
	AddDays: '@AddDays("2026-12-05", 30)',
	AddMonths: '@AddMonths("2026-01-31", 1)',
	DaysBetween: '@DaysBetween("2026-12-05", "2026-12-25")',
	MonthsBetween: '@MonthsBetween("2026-01-15", "2026-12-05")',
	StartOf: '@StartOf("2026-12-05", "week")',
	// Data
	GroupBy:
		'@GroupBy([{team: "A", pts: 3}, {team: "B", pts: 5}, {team: "A", pts: 4}], "team", "pts")',
	Pivot:
		'@Pivot([{m: "Jan", cat: "Food", amt: 120}, {m: "Jan", cat: "Rent", amt: 900}, {m: "Feb", cat: "Food", amt: 140}], "m", "cat", "amt")',
	Top: `@Top(${PEOPLE}, "score", 2).name`,
	Between:
		'@Between([{d: "2026-01-03"}, {d: "2026-02-10"}, {d: "2026-03-01"}], "d", "2026-02-01", null)',
	Bucket:
		'@Bucket([{date: "2026-12-01", amt: 5}, {date: "2026-12-01", amt: 3}, {date: "2026-12-03", amt: 4}], "date", "day", "amt")',
	Cumulative: '@Cumulative([3, 5, 2], "")',
	MovingAvg: '@MovingAvg([{v: 2}, {v: 4}, {v: 6}, {v: 8}], "v", 2).v',
	Histogram: '@Histogram([1, 2, 2, 3, 7, 8, 9], 3)',
	Stats: '@Stats([4, 8, 15, 16, 23, 42])',
	// Random & time: drawn anew on every evaluation
	Random: '@Random(1, 6, true)',
	Pick: '@Pick(["rock", "paper", "scissors"])',
	Shuffle: '@Shuffle([1, 2, 3, 4, 5])',
	Now: '@Now()',
	Today: '@Today()'
};
