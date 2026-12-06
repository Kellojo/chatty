/** Sample programs for the layout and text components, shown in the review gallery. */
export const layoutTextExamples: { name: string; group: string; program: string; note?: string }[] =
	[
		{
			name: 'Box',
			group: 'Layout',
			program: `root = Col([header, tiles])
header = Box([Icon("sparkles", "md", "primary"), Title("Weekend plan", 3), Spacer(), Badge("3 stops", "muted")], "row", 2)
tiles = Box([morning, afternoon], "row", 3, null, null, null, null, null, null, null, "stretch", null, true)
morning = Box([Label("Morning"), Text("Farmers market and coffee at the harbour.")], "col", 1, 4, "muted", "lg", false, null, null, 1)
afternoon = Box([Label("Afternoon"), Text("Coastal walk to the lighthouse, 6 km.")], "col", 1, 4, "info", "lg", false, null, null, 1)`
		},
		{
			name: 'Box (colored banner)',
			group: 'Layout',
			program: `root = Col([banner])
banner = Box([Title("Flight on time", 3), Text("Gate B12 · boards 14:35")], "col", 1, 5, "#1d4ed8", "xl")`,
			note: 'A raw CSS background gets white or dark text, whichever contrasts more; nested Title and Text follow it.'
		},
		{
			name: 'Carousel',
			group: 'Layout',
			program: `root = Col([Title("Lisbon day trips", 3), trips])
trips = Carousel([sintra, cascais, setubal, obidos], 220)
sintra = Card([Text("Palaces and misty hills, 40 min by train."), Badge("Half day", "success")], "Sintra")
cascais = Card([Text("Beaches and a seaside promenade."), Badge("Easy", "success")], "Cascais")
setubal = Card([Text("Dolphins in the Sado estuary."), Badge("Full day", "warning")], "Setúbal")
obidos = Card([Text("Walled medieval town, cherry liqueur."), Badge("Full day", "warning")], "Óbidos")`
		},
		{
			name: 'Popover',
			group: 'Layout',
			program: `root = Col([rate, Text("Ask about the fees before you sign."), Popover("What is APR?", "The annual percentage rate: the yearly cost of a loan including fees.")])
rate = Box([Box([Label("APR"), info], "row", 1), Title("4.9%", 2)], "col", 1, 4, "muted", "lg")
info = Popover([Icon("info", "sm")], [Text("Fixed for 10 years, then variable."), Caption("Source: lender offer, 2 Dec")])`
		},
		{
			name: 'Spacer',
			group: 'Layout',
			program: `root = Col([Card([Row([Text("Total"), Spacer(), Title("€ 128.40", 3)]), Row([Caption("Incl. VAT"), Spacer(), Link("Receipt", "https://example.com/receipt")])], "Order #4821")])`
		},
		{
			name: 'Spacer (what it does)',
			group: 'Layout',
			program: `root = Col([Caption("Without a Spacer, items sit side by side:"), Box([Badge("Start"), Badge("End")], "row", 2, 3, null, "lg", true), Caption("With Spacer() between them, it takes the free space and pushes End to the far edge:"), Box([Badge("Start"), Spacer(), Badge("End")], "row", 2, 3, null, "lg", true)])`,
			note: 'The Spacer itself draws nothing; it only fills the free space in its Row or Box.'
		},
		{
			name: 'Label',
			group: 'Content',
			program: `root = Col([Label("Notification channels"), Row([Checkbox($email, "Email"), Checkbox($push, "Push")])])
$email = true
$push = false`
		},
		{
			name: 'Markdown',
			group: 'Content',
			program: `root = Col([Title("Release notes", 2), Card([notes])])
notes = Markdown("## v2.4\\n\\n- **Faster** search across chats\\n- Calendar agenda view\\n- Fixed: reminders firing twice\\n\\n| Area | Change |\\n| --- | --- |\\n| Search | 3× faster |\\n| Sync | Retries offline |\\n\\nSee the \`settings\` page for details.")`
		},
		{
			name: 'Markdown (nested fence stays code)',
			group: 'Content',
			program:
				'root = Col([Markdown("A program is written in a fence:\\n\\n```openui\\nroot = Col([Text(\\"hi\\")])\\n```")])',
			note: 'An openui fence inside Markdown shows as plain code, never as a nested widget.'
		},
		{
			name: 'Quote',
			group: 'Content',
			program: `root = Col([Label("Quotation"), Quote("Simplicity is prerequisite for reliability.", "Edsger W. Dijkstra"), Label("Callout"), Quote("Remember: the office is closed on Friday for the move.")])`,
			note: 'With a cite it is a quotation; without one, a callout.'
		},
		{
			name: 'Code',
			group: 'Content',
			program: `root = Col([Text("Debounce a function in TypeScript:"), snippet])
snippet = Code("export function debounce<T extends unknown[]>(fn: (...args: T) => void, ms = 200) {\\n\\tlet timer: ReturnType<typeof setTimeout>;\\n\\treturn (...args: T) => {\\n\\t\\tclearTimeout(timer);\\n\\t\\ttimer = setTimeout(() => fn(...args), ms);\\n\\t};\\n}", "ts")`
		},
		{
			name: 'Math',
			group: 'Content',
			program: `root = Col([Card([Text("Monthly payment on a loan:"), Math("M = P \\\\frac{r(1+r)^n}{(1+r)^n - 1}"), Row([Text("where"), Math("r = 0.049 / 12", true), Text("and"), Math("n = 120", true)], "sm")], "Mortgage")])`
		},
		{
			name: 'Icon',
			group: 'Content',
			program: `root = Col([sizes, colors, Row([Icon("circle-check", "sm", "success"), Text("Backup finished")], "sm"), Row([Icon("triangle-alert", "sm", "danger"), Text("Disk 92% full")], "sm")])
sizes = Box([sm, md, lg, xl], "row", 5)
sm = Box([Box([Icon("sparkles", "sm")], "col", 0, null, null, null, null, null, 32, null, "center", "center"), Caption("sm")], "col", 1, null, null, null, null, null, null, null, "center")
md = Box([Box([Icon("sparkles", "md")], "col", 0, null, null, null, null, null, 32, null, "center", "center"), Caption("md")], "col", 1, null, null, null, null, null, null, null, "center")
lg = Box([Box([Icon("sparkles", "lg")], "col", 0, null, null, null, null, null, 32, null, "center", "center"), Caption("lg")], "col", 1, null, null, null, null, null, null, null, "center")
xl = Box([Box([Icon("sparkles", "xl")], "col", 0, null, null, null, null, null, 32, null, "center", "center"), Caption("xl")], "col", 1, null, null, null, null, null, null, null, "center")
colors = Box([sun, rain, snow, wind], "row", 5)
sun = Box([Icon("sun", "lg", "warning"), Caption("warning")], "col", 1, null, null, null, null, null, null, null, "center")
rain = Box([Icon("info", "lg", "info"), Caption("info")], "col", 1, null, null, null, null, null, null, null, "center")
snow = Box([Icon("snowflake", "lg", "primary"), Caption("primary")], "col", 1, null, null, null, null, null, null, null, "center")
wind = Box([Icon("wind", "lg", "muted"), Caption("muted")], "col", 1, null, null, null, null, null, null, null, "center")`
		}
	];
