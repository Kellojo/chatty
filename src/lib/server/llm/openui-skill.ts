/**
 * The bundled `interactive-ui-extras` skill: the OpenUI components and
 * functions the system prompt leaves out (`openui.ts`), as a skill the model
 * loads on demand, so the prompt stays small for local models. Coding agents
 * don't get that prompt: `references/basics.md` gives them its content, and the
 * first message of a coding chat points there (`../t3/turn-context.ts`).
 *
 * Generated from the library and the gallery's example programs, so it can't
 * drift: `openuiSkillFiles()` returns every file of the skill, and
 * `openui-skill.spec.ts` checks them against the committed copy in
 * `skills/defaults/interactive-ui-extras/` (seeded at boot like any bundled
 * skill). After changing the library or the examples, regenerate with
 *
 *     UPDATE_OPENUI_SKILL=1 pnpm test:unit -- --run --project server src/lib/server/llm/openui-skill.spec.ts
 */
import {
	OPENUI_ROOT,
	OPENUI_SKILL_NAME,
	openuiComponentReach,
	openuiLibrary,
	openuiLibraryFor
} from '$lib/openui/library.js';
import { signatureLine } from '$lib/openui/signature.js';
import type { ExampleProgram } from '$lib/openui/gallery.js';
import { compositionExamples } from '$lib/openui/examples/compositions.js';
import { coreExamples } from '$lib/openui/examples/core.js';
import { drawingMediaExamples } from '$lib/openui/examples/drawing-media.js';
import { inputsPlayExamples } from '$lib/openui/examples/inputs-play.js';
import { layoutTextExamples } from '$lib/openui/examples/layout-text.js';
import { widgetExamples } from '$lib/openui/examples/widgets.js';
import { openuiFunctionGroupLines, openuiPrompt, openuiTypeLines } from './openui.js';

export { OPENUI_SKILL_NAME };

/** The core components and syntax, for models without the system prompt section. */
export const OPENUI_BASICS_REFERENCE = 'references/basics.md';

const DESCRIPTION =
	'Extra ```openui UI. Load for: comparing flights, drawings and diagrams, live HTML/CSS demos, videos to watch (embedded YouTube), code and math blocks, timers, games and quizzes, dice, forms and date pickers, date math (days until), loans and finance, colors. Not needed when core components suffice.';

/** A dice game the gallery has no example of: a click draws anew (see `functions/volatile.ts`). */
const DICE: ExampleProgram = {
	name: 'Dice game',
	group: 'Play',
	note: '@Random in a Button action draws anew on every click; once the game is over, Play again replaces Roll.',
	program: `root = Col([card, Celebration(over)])
$a = 1
$b = 1
$score = 0
over = $score >= 30
face1 = Box([Title("" + $a)], "col", 0, 4, "muted", "lg", true, 64, 64, null, "center", "center")
face2 = Box([Title("" + $b)], "col", 0, 4, "muted", "lg", true, 64, 64, null, "center", "center")
card = Card([Row([face1, face2], "md", "center"), Stat("Score", $score, over ? "done!" : "goal: 30"), over ? again : roll], "Roll to 30")
roll = Button("Roll", Action([@Set($a, @Random(1, 6, true)), @Set($b, @Random(1, 6, true)), @Set($score, $score + $a + $b)]))
again = Button("Play again", @Reset($a, $b, $score), "outline")`
};

const EXAMPLES: ExampleProgram[] = [
	...coreExamples,
	...drawingMediaExamples,
	...layoutTextExamples,
	...inputsPlayExamples,
	...widgetExamples,
	...compositionExamples,
	DICE
];

interface Reference {
	file: string;
	title: string;
	/** When to read it: shown in the skill body and atop the file. */
	when: string;
	/** Example names, from `EXAMPLES`. */
	examples: string[];
}

const REFERENCES: Reference[] = [
	{
		file: 'drawing.md',
		title: 'Drawing',
		when: 'custom diagrams, flows, gauges, sparklines or illustrations drawn with Svg shapes',
		examples: ['Bar diagram', 'Flow diagram', 'Clock face with a movable hand', 'Sparkline']
	},
	{
		file: 'media-layout.md',
		title: 'Media and layout',
		when: 'styled HTML, videos, swipeable cards, banners and tiles (HtmlView, YouTube, Carousel, Box)',
		examples: ['Styled HTML snippet', 'YouTube link', 'Carousel', 'Box']
	},
	{
		file: 'rich-text.md',
		title: 'Rich text',
		when: 'explanations with formulas, code, quotes or tooltips (Markdown, Math, Code, Quote, Popover)',
		examples: ['Data explainer', 'Code', 'Quote', 'Popover']
	},
	{
		file: 'forms-calculators.md',
		title: 'Forms and calculators',
		when: 'forms to fill in, calculators, date math (days until), date ranges and switchable views (Form, DatePicker, SegmentedControl, finance and date functions)',
		examples: ['Form', 'Mortgage calculator', 'DatePicker', 'Product comparison']
	},
	{
		file: 'games.md',
		title: 'Games and practice',
		when: 'quizzes, flashcards, dice, timers and celebrations',
		examples: ['Quiz', 'Dice game', 'Flashcard', 'Timer (short)']
	},
	{
		file: 'flights.md',
		title: 'Flights',
		when: 'flights to show or compare',
		examples: ['Flights (compare)', 'Flights (round trip)']
	}
];

/** Single-quoted YAML scalar. */
const yaml = (text: string) => `'${text.replaceAll("'", "''")}'`;

function example(name: string): ExampleProgram {
	const found = EXAMPLES.find((e) => e.name === name);
	if (!found) throw new Error(`openui skill: no example named "${name}"`);
	return found;
}

function referenceFile(ref: Reference): string {
	return [
		`# ${ref.title}`,
		'',
		`Use for ${ref.when}. Each program is complete; adapt it, keep the syntax.`,
		...ref.examples.flatMap((name) => {
			const e = example(name);
			return [
				'',
				`## ${e.name}`,
				...(e.note ? ['', e.note] : []),
				'',
				'```openui',
				e.program,
				'```'
			];
		}),
		''
	].join('\n');
}

/**
 * The system prompt's section for coding agents. Without tool names, so it lists no tool-fed
 * widget: a coding chat's messages don't keep the tools' results, which `@Tool` and Links read.
 */
function basicsFile(): string {
	const chart = example('Chart (bar)');
	return [
		'# Basics',
		'',
		'For coding agents in a Chatty chat, whose system prompt does not explain ```openui fences. Chatty renders a fence in your reply as live UI; everywhere else (files, commits, pull requests) it is plain code, so write it only in chat replies.',
		'',
		'- Write the data into the program. `@Tool(…)`, `Links` and the other cards that read tool results do not work in coding chats, even where a tool description suggests them; cite web pages as markdown links.',
		'- For mockups, and diagrams worth keeping, use the canvas_* tools instead.',
		`- More components (flights, drawings, code, forms, timers, games): load_skill \`${OPENUI_SKILL_NAME}\`.`,
		'',
		openuiPrompt(),
		'',
		'```openui',
		chart.program,
		'```',
		''
	].join('\n');
}

/** The components the essential prompt leaves out, as signature lines under their groups. */
function componentSections(): string[] {
	const spec = openuiLibrary.toSpec();
	const extra = (n: string) => openuiComponentReach(n) === 'extra' && !!spec.components[n];
	const groups = [...(spec.componentGroups ?? [])];
	const grouped = new Set(groups.flatMap((g) => g.components));
	const ungrouped = Object.keys(spec.components).filter((n) => !grouped.has(n));
	if (ungrouped.length) groups.push({ name: 'Other', components: ungrouped });
	return groups.flatMap((g) => {
		const names = g.components.filter(extra);
		return names.length
			? ['', `${g.name}:`, ...names.map((n) => signatureLine(spec.components[n]))]
			: [];
	});
}

/** Shared prop types the extras use that the essential prompt doesn't spell out. */
function extraTypeLines(): string[] {
	const taught = new Set(openuiTypeLines(openuiLibraryFor()));
	return openuiTypeLines(openuiLibrary).filter((line) => !taught.has(line));
}

function skillFile(): string {
	const types = extraTypeLines();
	const body = [
		'**Say each thing once.** The fence carries the content: one framing sentence before it, nothing after it that repeats it, and no markdown table or list beside swatches, stats or steps it shows. A direct answer ("about 3 hours by train") stays in the text; the UI adds only what is new (the route on a map, not the same figure again). Every card earns its place: no tips or notes card the user didn’t ask for, no decorative mock-up.',
		`These extend the openui components and functions in your system prompt: use them in the same \`\`\`openui fences, mixed freely with the core ones, under the same syntax rules (\`root = ${OPENUI_ROOT}([...])\`, positional arguments, lists in [ ]). Define every name you use; never leave a placeholder.`,
		`No openui section in your system prompt (coding agents)? Read ${OPENUI_BASICS_REFERENCE} first: the syntax and the core components.`,
		'Only the listed components exist: you cannot define new ones. Write exactly one ```openui fence per reply; draft and check it in your thinking, then write it once; never show a draft and then a fix (the app repairs small slips). Define only names the root reaches; every control changes what shows (a SegmentedControl switches views: `$view == "Grid" ? grid : flex`).',
		'Headings are `Title(text, level)`; `Text(text, tone?)` takes no level. Action steps run in order, and later steps see earlier @Set values; `Action([steps])` takes only that list, and each `Button(label, action, variant?)` closes before the next.',
		'HtmlView is only for live HTML/CSS demos: one HTML string holding all its CSS in its own `<style>` (classes without one render blank); never nest one CSS rule inside another.',
		'Box is for coloured tiles; prefer Card/Row/Col otherwise. Its arguments are positional too (children, direction, gap, padding, background, radius, border, width, height, …), skipped ones `null`. A die face: `Box([Title("6")], "col", 0, 4, "muted", "lg", true, 64, 64, null, "center", "center")`; a colour swatch: `Box([Caption("#C2A08B")], "col", 0, 3, "#C2A08B", "md", true, 96, 64)`.',
		'Celebration and other effects go inside the root list, never in a fence of their own. A game that ends swaps its controls for the result once someone wins: `over ? Col([result, again]) : play`.',
		'Only the listed functions exist (no @String, @Number or if()): join a number into text with `"" + n`, branch with `c ? a : b`, and show computed dates and weekdays with @FormatDate instead of typing them (`@FormatDate(day, "weekday")`).',
		'Svg: every shape goes in its Svg children list (inline or by a name listed there). With sliders, labels and shapes that depend on them are computed from them (`SvgText("a² = " + $a * $a, …)`); otherwise draw it fixed and leave the sliders out.',
		'Captions and notes describe only what the UI does or a tool returned.',
		'',
		'## Components (? = optional, untyped = string)',
		...componentSections(),
		...(types.length ? ['', ...types] : []),
		'',
		'## Functions',
		'',
		...openuiFunctionGroupLines(openuiLibrary.toSpec().functions ?? {}),
		'',
		'## Examples',
		'',
		'Read one with read_skill_reference before writing a bigger program of that kind:',
		...REFERENCES.map((r) => `- references/${r.file}: ${r.when}`)
	];
	return [
		'---',
		`name: ${OPENUI_SKILL_NAME}`,
		'title: Interactive UI extras',
		`description: ${yaml(DESCRIPTION)}`,
		'tools: []',
		'enabled: true',
		'source: bundled',
		"version: '1.0.0'",
		'author: ai-chat',
		'---',
		'',
		...body,
		''
	].join('\n');
}

/**
 * Every file of the skill by path relative to its folder: `skill.md`,
 * `references/basics.md` and `references/<theme>.md`.
 */
export function openuiSkillFiles(): Record<string, string> {
	return {
		'skill.md': skillFile(),
		[OPENUI_BASICS_REFERENCE]: basicsFile(),
		...Object.fromEntries(REFERENCES.map((r) => [`references/${r.file}`, referenceFile(r)]))
	};
}
