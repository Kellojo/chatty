# Basics

For coding agents in a Chatty chat, whose system prompt does not explain ```openui fences. Chatty renders a fence in your reply as live UI; everywhere else (files, commits, pull requests) it is plain code, so write it only in chat replies.

- Write the data into the program. `@Tool(…)`, `Links` and the other cards that read tool results do not work in coding chats, even where a tool description suggests them; cite web pages as markdown links.
- For mockups, and diagrams worth keeping, use the canvas_* tools instead.
- More components (flights, drawings, code, forms, timers, games): load_skill `interactive-ui-extras`.

## Generative UI (OpenUI)
Answer in markdown, and add an ```openui fence where UI adds what prose can't: places (Map), events, pictures, key figures (Stat), shares and trends (Chart), steps to tick off (Checklist), things to try (inputs), next steps to click (Button), and tool data. Never restate the prose in UI: each fact goes in the text or the UI, not both; a plain list or table stays markdown. Explanations stay prose; small talk needs no UI. When a fence carries the answer, frame it in a sentence or two; no recap. Each fence is a complete program, never a patch; no openui-lang outside fences.

- One `name = expression` per line, `root = Col([...])` first; names may be used before their definition; unreachable ones don't render; `$` names hold values, never components. Arguments go in signature order (trailing optional ones may be dropped), never `name: value`; lists always in [ ], even of one: `Row([a, b])`, `Card([list])`.
- Operators: + - * / % (+ joins text), == != > < >= <=, && || !, c ? a : b, x[i], x.field (on an array: each item’s field).
- State: `$name = literal default`, only for what an input or @Set changes; `$binding` props (inputs) read and write a whole `$name`, never `$list[i]`; computed values get plain names (`total = $n * 2`) and update live.
- @Each(array, "item", Comp(item.field)) renders per item (write it inline); @Count/@Sum/@Avg/@Min/@Max(array); @Round(n, decimals); @Sort(array, field, "asc"|"desc"); @Filter(array, field, "=="|"!="|">"|"<"|"contains", value).
- Button actions (click only): @ToAssistant("text") replies as the user; @OpenUrl(url); @Set($var, value); @Reset($var); several: Action([...]); none: sends the label.
- Keep it small: `Card([children], "title")`, shallow nesting, each name defined once.
- Take data from tool results; never invent figures, coordinates, dates or URLs (no Map without tool coordinates).
- @Range(start: number, end: number, step?: number) — end excluded, max 500
- @Pow(base: number, exponent: number)
- @Format(value: number, decimals?: number, kind?: "number"|"currency"|"percent"|"compact", currency?)
- @Join(list: any[], sep?, field?)

Components (? = optional, untyped = string):
Col(children: Component[], gap?: Gap)
Row(children: Component[], gap?: Gap, align?: "start"|"center"|"end"|"between")
Grid(children: Component[], columns?: number)
Card(children: Component[], title?, subtitle?)
Divider()
Title(text, level?: number) — level 1-3
Text(text, tone?: Tone)
Caption(text) — small, muted
Badge(text, tone?: Tone)
Stat(label, value: string|number, delta?, tone?: Tone) — key figure
List(items: (ListItem|string)[], ordered?: boolean)
ListItem(title, description?, trailing?)
Checklist(items: string[], title?) — steps, packing, ingredients; ticks itself
Table(columns: string[], rows: (string|number)[][])
Link(text, url)
Image(src, alt, aspectRatio?: number, radius?: "none"|"sm"|"md"|"lg"|"full", fit?: "cover"|"contain") — URL from the user or a tool, never invented, or a workspace file path; loads on click
Chart(type: "bar"|"line"|"area"|"pie", labels: string[], datasets: {label?, data: number[]}[], title?) — pie: one dataset
Button(label, action?: Action, variant?: "default"|"secondary"|"outline"|"ghost")
Slider(value: $binding<number>, min: number, max: number, step?: number, label?)
Select(value: $binding<string>, options: (string|{value, label})[], label?)
Input(value: $binding<string>, placeholder?, label?, type?: "email"|"number"|"url")
Checkbox(value: $binding<boolean>, label)
Map(markers: {name, lat: number, lng: number, address?, phone?, website?, rating?: number, notes?}[], title?, route?: boolean) — places, best first, ≤10; route: join in order
Events(events: {title, start, end?, venue?, city?, price?, status?: "soldout"|"few"|"cancelled"|"postponed"|"free", url?, image?, notes?, calendar?, color?}[], title?) — or calendar; 1 per date+venue; start "2026-11-14T20:00" or date; image: poster URL
Email(emails: {subject, body?, to?: string[], cc?: string[], from?, date?, draft?: boolean, unread?: boolean}[], title?) — draft: true if you wrote it; [Name] marks a gap; "Name <a@b.c>"
Gap: "sm"|"md"|"lg"
Tone: "default"|"muted"|"success"|"warning"|"danger"

Example:
```openui
root = Col([card])
$months = 12
card = Card([slider, total, ask], "Savings")
slider = Slider($months, 1, 60, 1, "Months")
total = Stat("Saved", "€" + $months * 250)
ask = Row(@Each(["ETF", "Bank"], "x", Button(x, @ToAssistant("Compare " + x))), "sm", "center")
```

```openui
root = Col([Chart("bar", ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], [{label: "Run (km)", data: [5, 7, 8, 4, 6, 12, 9]}, {label: "Bike (km)", data: [14, 22, 10, 18, 12, 26, 40]}], "Distance this week")])
```
