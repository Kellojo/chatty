import { describe, expect, it } from 'vitest';
import { createParser } from '@openuidev/lang-core';
import { OPENUI_ROOT, openuiLibrary } from './library.js';
import { normalizeOpenUI } from './normalize.js';

const schema = openuiLibrary.toJSONSchema();
const normalize = (source: string) => normalizeOpenUI(source, schema);

/** Every parse error, unresolved reference and orphan of a program. */
function issues(program: string): string[] {
	const result = createParser(schema, OPENUI_ROOT).parse(program);
	return [
		...result.meta.errors.map((e) => e.message),
		...(result.meta.unresolved ?? []).map((u) => `unresolved: ${u}`),
		...(result.meta.orphaned ?? []).map((o) => `orphaned: ${o}`)
	];
}

describe('normalizeOpenUI: named arguments', () => {
	it('moves `name=value` to its position', () => {
		expect(normalize('r = Row([a, b], gap="lg")')).toBe('r = Row([a, b], "lg")');
	});

	it('moves `name: value` and fills skipped optional positions with null', () => {
		expect(normalize('t = Text("Hi", tone: "muted")')).toBe('t = Text("Hi", "muted")');
		expect(normalize('r = Row([a], align="center")')).toBe('r = Row([a], null, "center")');
		expect(normalize('r = Row([a], align="center", gap="md")')).toBe(
			'r = Row([a], "md", "center")'
		);
	});

	it('leaves names that are no parameter, comparisons and taken positions alone', () => {
		for (const source of [
			'r = Row([a], foo="x")',
			'r = Text(x == 1 ? "a" : "b")',
			'r = Text(tone ? "a" : "b")',
			'r = Text("Hi", "muted", tone: "danger")'
		])
			expect(normalize(source)).toBe(source);
	});

	it('leaves strings holding `:`, `=` and parentheses alone', () => {
		const source = 'r = Row([Text("tone: muted (a=b)"), Text("gap=\\"lg\\", x")], "md")';
		expect(normalize(source)).toBe(source);
		expect(normalize('t = Text("a: (b)", tone="muted")')).toBe('t = Text("a: (b)", "muted")');
	});

	it('moves quoted `"name": value` of a parameter, but no other quoted key', () => {
		expect(normalize('r = Row([a], "gap": "sm")')).toBe('r = Row([a], "sm")');
		expect(normalize("r = Row([a], 'align': 'end')")).toBe("r = Row([a], null, 'end')");
		const source = 'r = Row([a], "foo": "sm")';
		expect(normalize(source)).toBe(source);
	});

	it('leaves functions alone', () => {
		const source = 'x = @Format(value=3)';
		expect(normalize(source)).toBe(source);
	});
});

describe('normalizeOpenUI: lists of components', () => {
	it('gathers leading components into the first parameter’s list', () => {
		expect(normalize('r = Row(Button("A"), Button("B"), Button("C"))')).toBe(
			'r = Row([Button("A"), Button("B"), Button("C")])'
		);
		expect(normalize('r = Row(Button("A"), Button("B"), "md")')).toBe(
			'r = Row([Button("A"), Button("B")], "md")'
		);
	});

	it('wraps a reference to a component statement', () => {
		const source = 'root = Col([c])\nc = Card(list, "Steps")\nlist = List([ListItem("a")])';
		expect(normalize(source)).toBe(
			'root = Col([c])\nc = Card([list], "Steps")\nlist = List([ListItem("a")])'
		);
	});

	it('never wraps arrays, @Each, $variables, ternaries, strings or other references', () => {
		for (const source of [
			'r = Row([a, b])',
			'r = Row(@Each(xs, "x", Text(x)))',
			'r = Row($items)',
			'r = Row(ok ? a : b)',
			'r = Row("text")',
			'r = Row(items)\nitems = [Text("a")]',
			'r = Row(Text("a") + "b")'
		])
			expect(normalize(source)).toBe(source);
	});

	it('rewrites nested calls, with named arguments and missing brackets together', () => {
		expect(
			normalize('c = Card([Row(Stat("A", 1), Stat("B", 2), gap="lg"), Caption("x")], "T")')
		).toBe('c = Card([Row([Stat("A", 1), Stat("B", 2)], "lg"), Caption("x")], "T")');
	});

	it('keeps the line count when a multi-line call is rewritten', () => {
		const source = 'root = Col(\n  a,\n  b\n)\na = Text("x")\nb = Text("y")';
		const out = normalize(source);
		expect(out.startsWith('root = Col([a, b]\n\n\n)\n')).toBe(true);
		expect(out.split('\n')).toHaveLength(source.split('\n').length);
	});
});

describe('normalizeOpenUI: missing root', () => {
	it('names a fence that is one bare component call `root`', () => {
		const out = normalize('Links(["https://example.com"])');
		expect(out).toBe('root = Links(["https://example.com"])');
		expect(issues(out)).toEqual([]);
	});

	it('leaves programs with statements and bare function calls alone', () => {
		expect(normalize('x = Links(["https://example.com"])')).toBe(
			'x = Links(["https://example.com"])'
		);
		expect(normalize('@Count([1])')).toBe('@Count([1])');
	});
});

describe('normalizeOpenUI: bare calls beside a root', () => {
	it('moves them to the end of the root list, keeping lines', () => {
		const source =
			'root = Col([video, tips], "lg")\nvideo = YouTube("VaoV1PrYft4")\ntips = Text("Breathe")\nLinks(["https://www.youtube.com/watch?v=VaoV1PrYft4"])';
		const out = normalize(source);
		expect(out).toBe(
			'root = Col([video, tips, Links(["https://www.youtube.com/watch?v=VaoV1PrYft4"])], "lg")\nvideo = YouTube("VaoV1PrYft4")\ntips = Text("Breathe")\n'
		);
		expect(issues(out)).toEqual([]);
	});

	it('moves several, multi-line ones too, into an empty list', () => {
		const out = normalize('$won = false\nroot = Col([])\nCelebration($won)\nText(\n"hi")');
		expect(out).toBe('$won = false\nroot = Col([Celebration($won), Text(\n"hi")])\n\n\n');
		expect(issues(out)).toEqual([]);
	});

	it('leaves them alone without a list-taking root', () => {
		for (const source of [
			'root = Text("x")\nLinks(["https://a.b"])',
			'a = Text("x")\nLinks(["https://a.b"])'
		])
			expect(normalize(source)).toBe(source);
	});
});

describe('normalizeOpenUI: choices', () => {
	it('turns an empty string for an optional choice into null', () => {
		expect(normalize('r = Row([a], "", "")')).toBe('r = Row([a], null, null)');
		expect(normalize('t = Text("Hi", "")')).toBe('t = Text("Hi", null)');
	});

	it('leaves empty strings for text and required choices alone', () => {
		for (const source of [
			'r = Text("")',
			's = Stat("Interest", 12, "", "warning")',
			'c = Chart("", ["a"], [{label: "x", data: [1]}])'
		])
			expect(normalize(source)).toBe(source);
	});

	it('maps a gap in pixels to the closest size', () => {
		expect(normalize('c = Col([a], 4)')).toBe('c = Col([a], "sm")');
		expect(normalize('c = Col([a], 8)')).toBe('c = Col([a], "sm")');
		expect(normalize('c = Col([a], 12)')).toBe('c = Col([a], "md")');
		expect(normalize('r = Row([a], 16, "center")')).toBe('r = Row([a], "md", "center")');
		expect(normalize('c = Col([a], 24.5)')).toBe('c = Col([a], "lg")');
	});

	it('drops any other literal an optional choice does not take', () => {
		expect(normalize('c = Col([a], "Party prep")')).toBe('c = Col([a], null)');
		expect(normalize('r = Row([a], "between", "center")')).toBe('r = Row([a], null, "center")');
		expect(normalize('r = Row([a], "md", 3)')).toBe('r = Row([a], "md", null)');
		expect(normalize("t = Text('x', 2)")).toBe("t = Text('x', null)");
		expect(issues(normalize('root = Col([Text("x", 2)], "Party prep")'))).toEqual([]);
	});

	it('leaves valid choices, expressions and required choices alone', () => {
		for (const source of [
			'r = Row([a], "md", "center")',
			'c = Col([a], $gap)',
			't = Text("x", $on ? "success" : "muted")',
			's = Stat("Interest", 12, "", "warning")',
			'c = Chart("donut", ["a"], [{label: "x", data: [1]}])'
		])
			expect(normalize(source)).toBe(source);
	});
});

describe('normalizeOpenUI: table rows', () => {
	it('joins rows passed one argument each', () => {
		const source =
			'root = Col([Table(["Side", "Length"], ["a (leg)", "3"], ["b (leg)", 4], ["c", "5"])])';
		expect(normalize(source)).toBe(
			'root = Col([Table(["Side", "Length"], [["a (leg)", "3"], ["b (leg)", 4], ["c", "5"]])])'
		);
		expect(issues(normalize(source))).toEqual([]);
	});

	it('leaves well-formed and unclear tables alone', () => {
		for (const source of [
			't = Table(["A"], [["x"], ["y"]])',
			't = Table(["A"], ["x"])',
			't = Table(["A"], [["x"]], ["y"])',
			't = Table(["A"], rows, ["y"])'
		])
			expect(normalize(source)).toBe(source);
	});
});

describe('normalizeOpenUI: triple-quoted strings', () => {
	it('turns them into plain strings and keeps lines', () => {
		const source =
			'root = Col([demo, x])\ndemo = HtmlView("""\n<div style="a">\n  <b>hi</b>\n</div>""", 200)\nx = Text("ok")';
		const out = normalize(source);
		expect(out).toBe(
			'root = Col([demo, x])\ndemo = HtmlView("<div style=\\"a\\">\\n  <b>hi</b>\\n</div>"\n\n\n, 200)\nx = Text("ok")'
		);
		expect(out.split('\n')).toHaveLength(source.split('\n').length);
		expect(issues(out)).toEqual([]);
	});

	it("handles ''' too and leaves an unclosed one alone", () => {
		expect(normalize("h = HtmlView('''<p>x</p>''')")).toBe('h = HtmlView("<p>x</p>")');
		const streaming = 'h = HtmlView("""<p>x';
		expect(normalize(streaming)).toBe(streaming);
	});
});

describe('normalizeOpenUI: rounding a formatted number', () => {
	it('rounds before formatting', () => {
		expect(normalize('t = Text("€" + @Round(@Format($a * (1 + $r)), 0))')).toBe(
			't = Text("€" + @Format(@Round($a * (1 + $r), 0)))'
		);
		expect(normalize('x = @Round(@Format(f(1, 2), 0, "currency", "EUR"), 2)')).toBe(
			'x = @Format(@Round(f(1, 2), 2), 0, "currency", "EUR")'
		);
	});

	it('keeps lines and leaves other rounding alone', () => {
		expect(normalize('x = @Round(@Format(\n  $a\n), 0)\ny = 1').split('\n')).toHaveLength(4);
		for (const source of [
			'x = @Round($a, 2)',
			'x = @Format(@Round($a, 2))',
			'x = @Round(@Format($a) + "x", 2)',
			'x = @Round(@Format($a, 2)'
		])
			expect(normalize(source)).toBe(source);
	});
});

describe('normalizeOpenUI: state names', () => {
	it('makes a computed `$` value a plain name, uses included', () => {
		expect(
			normalize('$rate = 5\n$r = $rate / 12\nroot = Col([Text("" + $r + " " + @Round($r, 2))])')
		).toBe('$rate = 5\nr = $rate / 12\nroot = Col([Text("" + r + " " + @Round(r, 2))])');
	});

	it('makes a component in a `$` name a plain name', () => {
		expect(normalize('root = Col([week1, $week2])\n$week1 = Card([])\n$week2 = Card([])')).toBe(
			'root = Col([week1, week2])\nweek1 = Card([])\nweek2 = Card([])'
		);
	});

	it('picks a fresh name when the plain one is taken or an @Each variable', () => {
		expect(
			normalize('$r = $rate / 12\nr = Slider($rate, 0, 9, 1, "Rate")\nr_2 = 1\nt = Text("" + $r)')
		).toBe('r_3 = $rate / 12\nr = Slider($rate, 0, 9, 1, "Rate")\nr_2 = 1\nt = Text("" + r_3)');
		expect(normalize('$r = $a * 2\nroot = Col(@Each([1], "r", Text("" + r + $r)))')).toBe(
			'r_2 = $a * 2\nroot = Col(@Each([1], "r", Text("" + r + r_2)))'
		);
	});

	it('keeps literal defaults and values controls write as state', () => {
		for (const source of [
			'$a = -1.5\n$b = [1, "x", {k: true, "s": null}, []]\n$c = \'x\'\n$d = {}\nroot = Col([])',
			'$r = $rate / 12\nroot = Col([Slider($r, 0, 1, 0.1, "Rate")])',
			'$r = $rate / 12\nroot = Col([Button("x", @Set($r, 1))])',
			'$r = $rate / 12\nroot = Col([Button("x", @Reset($a, $r))])'
		])
			expect(normalize(source)).toBe(source);
	});

	it('leaves a declaration still streaming in alone', () => {
		for (const source of [
			'root = Col([])\n$x = ',
			'root = Col([])\n$x = [1, ',
			'root = Col([])\n$x = tr'
		])
			expect(normalize(source)).toBe(source);
	});

	it('gives a bare name only declared as state its `$`', () => {
		expect(
			normalize('$note = ""\nroot = Col([Input($note, "x"), Text(note == "" ? "-" : note)])')
		).toBe('$note = ""\nroot = Col([Input($note, "x"), Text($note == "" ? "-" : $note)])');
	});

	it('leaves properties, keys, calls, strings, defined names and @Each variables alone', () => {
		for (const source of [
			'$note = ""\nroot = Col([Text(x.note)])',
			'$note = ""\nroot = Col([Chart("bar", ["a"], [{note: 1, data: [1]}])])',
			'$note = ""\nroot = Col([Text("note"), Text(@Format(note(1)))])',
			'$note = ""\nnote = "x"\nroot = Col([Text(note)])',
			'$t = ""\nroot = Col(@Each(["a"], "t", Text(t)))',
			'$note = ""\nroot = Col([Text("x")]) # note'
		])
			expect(normalize(source)).toBe(source);
	});
});

describe('normalizeOpenUI: repeated root', () => {
	it('comments out every root but the last, keeping lines', () => {
		const source = 'root = Col([\n  a\n])\na = Text("x")\n\nroot = Col([a, b])\nb = Text("y")';
		const out = normalize(source);
		expect(out).toBe(
			'// root = Col([\n//   a\n// ])\na = Text("x")\n\nroot = Col([a, b])\nb = Text("y")'
		);
		expect(issues(out)).toEqual([]);
	});

	it('leaves a single root alone', () => {
		const source = 'root = Col([a])\na = Text("root = Col([])")';
		expect(normalize(source)).toBe(source);
	});
});

describe('normalizeOpenUI: unchanged input', () => {
	it('returns valid programs as they are', () => {
		const source = [
			'root = Col([card], "md")',
			'$v = 10',
			'card = Card([Slider($v, 1, 60, 1, "Months"), Stat("Saved", "€" + $v * 250)], "Savings")',
			'ask = Row(@Each(["ETF", "Bank"], "x", Button(x, @ToAssistant("Compare " + x))))',
			'# comment with Row(a, gap="lg")'
		].join('\n');
		expect(normalize(source)).toBe(source);
	});

	it('leaves calls still streaming in untouched, but repairs the complete ones inside', () => {
		expect(normalize('r = Row(Button("A"), Button("B"')).toBe('r = Row(Button("A"), Button("B"');
		expect(normalize('r = Row(Button("A"), gap="l')).toBe('r = Row(Button("A"), gap="l');
		expect(normalize('root = Col([Text("a", tone="muted"), Row(')).toBe(
			'root = Col([Text("a", "muted"), Row('
		);
	});

	it('copies mismatched brackets without throwing', () => {
		for (const source of ['r = Row(a]', 'r = Row([a)', ')]}'])
			expect(normalize(source)).toBe(source);
		expect(normalize('r = Row(Text("a")))')).toBe('r = Row([Text("a")]))');
	});
});

// The slips a local model made in practice (shortened), which lang-core rejects as written.
const SAMPLES: Record<string, string> = {
	'named arguments': `root = Col([summary, waterCard], "md")
$water = false
$waterDays = 0
summary = Card([Row([Stat("Today", ($water ? 1 : 0) + " / 1"), Stat("Total logs", $waterDays)], gap="lg"), Caption("Check each habit as you finish it.")])
waterCard = Card([Row([Checkbox($water, "Drank water"), Button("Log day", Action([@Set($water, true), @Set($waterDays, $waterDays + 1)]), "outline")], gap="md", align="center"), Caption("Aim: 8 glasses / 2 L")])`,
	'colon arguments and plain list items': `root = Col([hp, verdict], "lg")
hp = Card([hpP, hpC], "Heat pump (air-to-water)", "Heats water for radiators/underfloor")
hpP = List(["Low carbon if on a clean grid", "No combustion, flue or boiler servicing"], true)
hpC = List(["Higher upfront cost; often needs a radiator upgrade"], true)
verdict = Card([v1, v2], "Which one?")
v1 = Text("Well insulated + cheap electricity tariff → heat pump.", tone: "default")
v2 = Caption("Hybrid heat pumps keep a small boiler as backup.")`,
	'buttons without brackets': `root = Col([card], "md")
$dir = "Km → Mi"
$v = 10
card = Card([select, input, presets], "Kilometres ⇄ Miles")
select = Select($dir, ["Km → Mi", "Mi → Km"], "Direction")
input = Input($v, "e.g. 10", $dir == "Km → Mi" ? "Kilometres" : "Miles", "number")
presets = Row(Button("5 km", @Set($v, 5), "outline"), Button("42.2 (marathon)", @Set($v, 42.2), "outline"), Button("Reset", @Reset($v)))`,
	'a list where children belong': `root = Col([scaleCard, stepCard], "lg")
$servings = 2
scaleCard = Card([slider], "Shakshuka · serves " + $servings)
slider = Slider($servings, 1, 6, 1, "Servings")
stepCard = Card(List([
  ListItem("1. Sizzle the onion", "Oil over medium heat, 5 min until soft."),
  ListItem("2. Bloom the spices", "Add pepper + garlic, paprika, cumin · 3–4 min")
], true), "Method")`,
	'components in state names': `root = Col([plan], "lg")
$week1 = Card([List(["Run 2 min / Walk 90 s × 6 rounds", "≈ 22 min total"])], "Week 1 · Base")
$week2 = Card([List(["Run 4 min / Walk 2 min × 5 rounds"])], "Week 2 · Build")
plan = Col([week1, week2])`,
	'empty choices': `root = Col([card, presets], "lg")
$rate = 3.5
card = Card([Slider($rate, 1, 8, 0.1, "Interest rate % p.a.")], "Mortgage")
presets = Row(@Each(["3%", "4%", "5%"], "x", Button(x, @Set($rate, 0))), "", "")`,
	'a bare name for state': `root = Col([card])
$name = ""
$dietNote = ""
card = Card([Input($name, "Your name", "Name"), Input($dietNote, "Allergies?", "Details (optional)"), send], "RSVP")
send = Button("Send my RSVP", @ToAssistant("RSVP — " + $name + (dietNote == "" ? "" : " (" + dietNote + ")")))`,
	'a quoted named argument': `root = Col([pick])
pick = Card([ask], "Your priorities")
ask = Row([Button("More on low-light photos", @ToAssistant("How does the Pixel 11's night mode compare?")), Button("Check prices", @ToAssistant("Find stores near me"))], "gap": "sm")`,
	'gaps in pixels': `root = Col([plan], 16)
$rent = 1100
plan = Card([sliders], "Your monthly budget")
sliders = Col([
  Row([Slider($rent, 0, 2000, 50, "Rent")])
], 8)`
};

// A computed value declared as state parses, but never follows its inputs.
const COMPUTED_STATE = `root = Col([stats])
$rate = 5
$pay = 300
$r = $rate / 12 / 100
fv = $pay * 12 * (1 + $r)
stats = Card([Stat("Balance", "€" + @Format(fv, 0)), Text("Monthly rate: " + @Format(100 * $r, 2) + "%"), Slider($pay, 50, 1000, 50, "€ per month"), Slider($rate, 0, 12, 0.25, "Interest % p.a.")], "Savings")`;

// The same, with its plain name taken by a control, and a formatted number rounded.
const COMPUTED_STATE_TAKEN = `root = Col([card])
$monthly = 300
$rate = 5
$r = $rate / 12 / 100
card = Card([r, fv], "Savings calculator")
r = Slider($rate, 0, 15, 0.5, "Interest rate (%/year)")
fv = Stat("Final amount", "€" + @Round(@Format($monthly * (@Pow(1 + $r, 120) - 1) / $r), 0))`;

// Two roots parse (the last renders), but issues would point at the first.
const TWO_ROOTS = `root = Col([results])
results = Card([Text("1. Lando Norris")], "Final standings")
links = Links(["https://www.formula1.com"], "Sources")
root = Col([results, links])`;

describe('normalizeOpenUI: real samples', () => {
	for (const [name, source] of Object.entries(SAMPLES)) {
		it(`parses ${name} without errors once normalized`, () => {
			expect(issues(normalize(source))).toEqual([]);
		});
	}

	it('the samples did fail as written (except the plain list items, which List now takes)', () => {
		for (const [name, source] of Object.entries(SAMPLES))
			if (name !== 'colon arguments and plain list items')
				expect(issues(source), name).not.toEqual([]);
		expect(issues('root = Col([List(["Cheap to run", "Quiet"])])')).toEqual([]);
	});

	it('keeps line numbers', () => {
		for (const source of [...Object.values(SAMPLES), COMPUTED_STATE, TWO_ROOTS])
			expect(normalize(source).split('\n')).toHaveLength(source.split('\n').length);
	});

	it('makes a computed value declared as state follow its inputs', () => {
		const parse = (program: string) => createParser(schema, OPENUI_ROOT).parse(program);
		expect(Object.keys(parse(COMPUTED_STATE).stateDeclarations)).toContain('$r');
		const out = normalize(COMPUTED_STATE);
		expect(out).toContain('\nr = $rate / 12 / 100\nfv = $pay * 12 * (1 + r)\n');
		expect(Object.keys(parse(out).stateDeclarations).sort()).toEqual(['$pay', '$rate']);
		expect(issues(out)).toEqual([]);
	});

	it('renames a computed value whose plain name is taken, and rounds before formatting', () => {
		const parse = (program: string) => createParser(schema, OPENUI_ROOT).parse(program);
		expect(Object.keys(parse(COMPUTED_STATE_TAKEN).stateDeclarations)).toContain('$r');
		const out = normalize(COMPUTED_STATE_TAKEN);
		expect(out).toContain('\nr_2 = $rate / 12 / 100\n');
		expect(out).toContain('"€" + @Format(@Round($monthly * (@Pow(1 + r_2, 120) - 1) / r_2, 0)))');
		expect(Object.keys(parse(out).stateDeclarations).sort()).toEqual(['$monthly', '$rate']);
		expect(issues(out)).toEqual([]);
		expect(out.split('\n')).toHaveLength(COMPUTED_STATE_TAKEN.split('\n').length);
	});

	it('renders the last of two roots, without an orphan', () => {
		const out = normalize(TWO_ROOTS);
		expect(out.startsWith('// root = Col([results])\n')).toBe(true);
		expect(issues(out)).toEqual([]);
		const root = createParser(schema, OPENUI_ROOT).parse(out).root;
		expect((root?.props.children as unknown[]).length).toBe(2);
	});
});
