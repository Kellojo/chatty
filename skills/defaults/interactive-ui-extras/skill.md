---
name: interactive-ui-extras
title: Interactive UI extras
description: 'Extra ```openui UI. Load for: comparing flights, drawings and diagrams, live HTML/CSS demos, videos to watch (embedded YouTube), code and math blocks, timers, games and quizzes, dice, forms and date pickers, date math (days until), loans and finance, colors. Not needed when core components suffice.'
tools: []
enabled: true
source: bundled
version: '1.0.0'
author: ai-chat
---

**Say each thing once.** The fence carries the content: one framing sentence before it, nothing after it that repeats it, and no markdown table or list beside swatches, stats or steps it shows. A direct answer ("about 3 hours by train") stays in the text; the UI adds only what is new (the route on a map, not the same figure again). Every card earns its place: no tips or notes card the user didn’t ask for, no decorative mock-up.
These extend the openui components and functions in your system prompt: use them in the same ```openui fences, mixed freely with the core ones, under the same syntax rules (`root = Col([...])`, positional arguments, lists in [ ]). Define every name you use; never leave a placeholder.
No openui section in your system prompt (coding agents)? Read references/basics.md first: the syntax and the core components.
Only the listed components exist: you cannot define new ones. Write exactly one ```openui fence per reply; draft and check it in your thinking, then write it once; never show a draft and then a fix (the app repairs small slips). Define only names the root reaches; every control changes what shows (a SegmentedControl switches views: `$view == "Grid" ? grid : flex`).
Headings are `Title(text, level)`; `Text(text, tone?)` takes no level. Action steps run in order, and later steps see earlier @Set values; `Action([steps])` takes only that list, and each `Button(label, action, variant?)` closes before the next.
HtmlView is only for live HTML/CSS demos: one HTML string holding all its CSS in its own `<style>` (classes without one render blank); never nest one CSS rule inside another.
Box is for coloured tiles; prefer Card/Row/Col otherwise. Its arguments are positional too (children, direction, gap, padding, background, radius, border, width, height, …), skipped ones `null`. A die face: `Box([Title("6")], "col", 0, 4, "muted", "lg", true, 64, 64, null, "center", "center")`; a colour swatch: `Box([Caption("#C2A08B")], "col", 0, 3, "#C2A08B", "md", true, 96, 64)`.
Celebration and other effects go inside the root list, never in a fence of their own. A game that ends swaps its controls for the result once someone wins: `over ? Col([result, again]) : play`.
Only the listed functions exist (no @String, @Number or if()): join a number into text with `"" + n`, branch with `c ? a : b`, and show computed dates and weekdays with @FormatDate instead of typing them (`@FormatDate(day, "weekday")`).
Svg: every shape goes in its Svg children list (inline or by a name listed there). With sliders, labels and shapes that depend on them are computed from them (`SvgText("a² = " + $a * $a, …)`); otherwise draw it fixed and leave the sliders out.
Captions and notes describe only what the UI does or a tool returned.

## Components (? = optional, untyped = string)

Layout:
Box(children?: Component[], direction?: "row"|"col", gap?: number, padding?: number, background?, radius?: "sm"|"md"|"lg"|"xl"|"full"|number, border?: boolean, width?: number|string, height?: number|string, flex?: number, align?: "start"|"center"|"end"|"stretch", justify?: "start"|"center"|"end"|"between", wrap?: boolean) — flex container, col by default; gap/padding in 4px steps; background: muted|card|primary|accent|success|warning|danger|info or a CSS color
Carousel(children: Component[], itemWidth?: number, gap?: number) — horizontal snap-scrolling row; each child itemWidth px wide (default 240)
Popover(trigger: string|Component[], content: string|Component[]) — click trigger (text or Icon, never a Button) to show content
Spacer() — fills free space in a Row

Content:
Label(text) — field or group label
Markdown(text) — prose: headings, lists, tables
Quote(text, cite?) — quotation or callout
Code(code, language?) — code block
Math(tex, inline?: boolean) — LaTeX formula
Icon(name, size?: "sm"|"md"|"lg"|"xl", color?) — lucide name, e.g. "map-pin"; color: Tone|primary|info

Inputs:
IconButton(icon, action?: Action, label?, variant?: "outline"|"ghost"|"solid") — round; icon: a lucide name
Pressable(children: Component[], action?: Action, selected?: boolean) — makes a tile clickable; needs an action
TextArea(value: $binding<string>, label?, placeholder?, rows?: number) — rows 2-20
SegmentedControl(value: $binding<string>, options: (string|{value, label})[], block?: boolean, label?) — 2-4 short choices
RadioGroup(value: $binding<string>, options: (string|{value, label, description?})[], label?, variant?: "list"|"pills"|"cards") — cards: choices with a description
DatePicker(value: $binding<string>, label?, min?, max?) — value, min, max: "YYYY-MM-DD"
Form(children: Component[], action?: Action, submitLabel?) — groups fields; action: its submit button (Enter submits)

Widgets:
Flights(flights: object[], title?) — one, or options to compare: {legs: [{from, to, depart?, arrive?, airline?, flight?, duration?, stops?: 0 (direct)|[{airport, layover?}]}], price?, cabin?, bags?, url?, notes?}; legs: outbound, return; airports "Berlin (BER)"; times local "2026-12-18T06:55"; unknown: omit, never guess

Play:
Timer(seconds: $binding<number>, label?) — countdown with own Start/Pause/Reset; Buttons only set the seconds
Flashcard(front: string|Component[], back: string|Component[], hint?) — flips when tapped
Celebration(when: boolean) — confetti when when turns true, e.g. Celebration($score == 5)

Drawing:
Svg(children: (Circle|Ellipse|Rect|Line|Path|Polyline|Polygon|SvgText|G)[], viewBox, label?, width?: number|string, height?: number|string) — diagram; scales to width. Colours: fg, muted, primary, success, warning, danger, info, chart1-5 or CSS
G(children: (Circle|Ellipse|Rect|Line|Path|Polyline|Polygon|SvgText)[], transform?, opacity?: number) — group; transform "translate(10 0) rotate(30 50 50)"
Circle(cx: number, cy: number, r: number, fill?, stroke?, strokeWidth?: number, opacity?: number)
Ellipse(cx: number, cy: number, rx: number, ry: number, fill?, stroke?, strokeWidth?: number, opacity?: number)
Rect(x: number, y: number, width: number, height: number, fill?, stroke?, strokeWidth?: number, opacity?: number, rx?: number) — rx rounds corners
Line(x1: number, y1: number, x2: number, y2: number, stroke?, strokeWidth?: number, opacity?: number)
Path(d, fill?, stroke?, strokeWidth?: number, opacity?: number) — d: path data (M L C A Z…)
Polyline(points, fill?, stroke?, strokeWidth?: number, opacity?: number) — points "0,0 10,5"
Polygon(points, fill?, stroke?, strokeWidth?: number, opacity?: number) — closed; points "0,0 10,5"
SvgText(text, x: number, y: number, size?: number, fill?, anchor?: "start"|"middle"|"end", weight?: "normal"|"medium"|"semibold"|"bold", halo?: boolean) — size in viewBox units (default ≈12px on screen); halo false: no outline

Media:
HtmlView(html, height?: number, title?) — static HTML+CSS, sandboxed; no JS, no network
YouTube(video, title?) — video id or URL from the user or a tool, never invented

## Functions

Math: @Sqrt(number: number) (null if negative); @Clamp(number: number, min: number, max: number); @Percent(part: number, total: number) (part/total*100; 0 if total is 0); @Lerp(a: number, b: number, t: number) (a + (b-a)*t); @Change(current: number, previous: number) (% change; null if previous is 0); @Convert(value: number, from, to) (units: mm cm m km in ft yd mi mg g kg oz lb st ml l tsp tbsp floz cup pt qt gal m/s km/h mph kn m2 km2 ft2 ha acre c f k); @Payment(principal: number, rate: number, periods: number) (per period; rate: % per period); @Allocate(total: number, weights: number[], decimals?: number) (total split by weights, parts add up exactly); @MixColor(from, to, t: number) (hex color t (0-1) of the way from → to)
Text: @Plural(n: number, word, plural?) ((3, "guest") → "3 guests"); @Pad(value: string|number, length: number, char?) ((7, 2) → "07"); @Upper(text); @Lower(text); @Trim(text); @Capitalize(text) (each word); @Split(text, sep?) (sep default ","; parts trimmed, empty dropped); @Replace(text, find, replacement) (every match); @Duration(seconds: number, style?: "short"|"clock") (seconds → "1h 20m"; clock: "1:20:00"); @Default(value?: any, fallback: any) (fallback if value is null, "" or NaN)
Lists: @Append(list: any[], item: any); @Prepend(list: any[], item: any); @Concat(list: any[], more: any[]); @Remove(list: any[], field, value: any) (items whose field == value; field "": the items); @RemoveAt(list: any[], index: number) (negative: from the end); @Update(list: any[], field, value: any, setField, setValue: any) (sets setField on items whose field == value); @Toggle(list: any[], item: any) (adds item, or removes it if present); @Includes(list: any[]|string, item: any) (list has item, or text contains it); @Find(list: any[], field, value: any) (first item whose field == value, or null); @IndexOf(list: any[], item: any) (-1 if missing); @Take(list: any[], n: number) (first n; negative: last n); @Slice(list: any[]|string, start: number, end?: number) (of a list or text; end excluded); @Unique(list: any[]); @Reverse(list: any[]); @Flatten(list: any[]) (one level); @Chunk(list: any[], size: number) (lists of size items)
Dates: @FormatDate(date: string|number, style?: "date"|"short"|"long"|"weekday"|"month"|"time"|"datetime"|"iso") (time/datetime need a time); @AddDays(date: string|number, days: number); @AddMonths(date: string|number, months: number) (Jan 31 + 1 → Feb 28); @DaysBetween(from: string|number, to: string|number); @MonthsBetween(from: string|number, to: string|number) (whole months); @StartOf(date: string|number, unit: "week"|"month"|"year") (week starts Monday)
Data: @GroupBy(rows: any[], key, field?, agg?: "sum"|"avg"|"count"|"min"|"max") (row per key; agg default sum of field, or count); @Pivot(rows: any[], rowKey, colKey, field?, agg?: "sum"|"avg"|"count"|"min"|"max") (row per rowKey, column per colKey); @Top(rows: any[], field, n: number, direction?: "desc"|"asc") (n rows with the largest field ("asc": smallest)); @Between(rows: any[], field, min?: any, max?: any) (rows with min <= field <= max (numbers, dates or text); null: open end); @Bucket(rows: any[], dateField, unit: "day"|"week"|"month", field?, agg?: "sum"|"avg"|"count"|"min"|"max") (rows per day/week/month of dateField, gaps filled); @Cumulative(rows: any[], field) (field → running total; field "": numbers); @MovingAvg(rows: any[], field, window: number) (field → mean of its last window values); @Histogram(values: number[], bins: number, min?: number, max?: number) ({key: bin start, value: count} rows); @Stats(values: number[]) ({count, min, max, mean, median, stdev})
Random & time: @Random(min: number, max: number, integer?: boolean) (integer: whole, max included); @Pick(list: any[]) (random item; null if empty); @Shuffle(list: any[]); @Now() (ISO date-time); @Today() (YYYY-MM-DD, local)

## Examples

Read one with read_skill_reference before writing a bigger program of that kind:
- references/drawing.md: custom diagrams, flows, gauges, sparklines or illustrations drawn with Svg shapes
- references/media-layout.md: styled HTML, videos, swipeable cards, banners and tiles (HtmlView, YouTube, Carousel, Box)
- references/rich-text.md: explanations with formulas, code, quotes or tooltips (Markdown, Math, Code, Quote, Popover)
- references/forms-calculators.md: forms to fill in, calculators, date math (days until), date ranges and switchable views (Form, DatePicker, SegmentedControl, finance and date functions)
- references/games.md: quizzes, flashcards, dice, timers and celebrations
- references/flights.md: flights to show or compare
