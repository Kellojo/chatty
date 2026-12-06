/**
 * Example programs for the core components (layout, content, inputs), one or
 * two per component, for the review gallery. `examples.spec.ts` parses and
 * evaluates each one.
 */
export const coreExamples: { name: string; group: string; program: string; note?: string }[] = [
	// ── Layout ────────────────────────────────────────────────────────────────
	{
		name: 'Col',
		group: 'Layout',
		program: `root = Col([Title("Packing list", 3), items, Caption("Pack the night before.")])
items = Col([Text("Passport and boarding pass"), Text("Charger and travel adapter"), Text("Rain jacket")], "sm")`,
		note: 'The default md gap between blocks; sm for the related lines inside.'
	},
	{
		name: 'Row',
		group: 'Layout',
		program: `root = Col([header, actions])
header = Row([Title("Order #4821", 3), Badge("Shipped", "success")], "md", "between")
actions = Row([Button("Track parcel", @OpenUrl("https://example.com/track/4821")), Button("Return an item", @ToAssistant("How do I return an item from order #4821?"), "outline")], "sm", "end")`,
		note: 'align: between pushes the badge to the edge; end right-aligns the buttons.'
	},
	{
		name: 'Grid',
		group: 'Layout',
		program: `root = Col([Grid([Card([Text("Upper body, 45 min")], "Mon"), Card([Text("Easy run, 5 km")], "Wed"), Card([Text("Legs and core, 50 min")], "Fri")], 3)])`,
		note: 'Three columns once the chat is wide enough; one on phones.'
	},
	{
		name: 'Card',
		group: 'Layout',
		program: `root = Col([card, plain])
card = Card([Text("Window seat 14A, one cabin bag. Check-in opens 24 h before departure."), Row([Badge("On time", "success"), Badge("Terminal 1", "muted")], "sm")], "LH 1166 · Frankfurt → Lisbon", "Fri 18 Dec · 08:15 – 10:35")
plain = Card([Text("A card without a title just groups its content.")])`
	},
	{
		name: 'Divider',
		group: 'Layout',
		program: `root = Col([Card([Row([Text("Subtotal"), Text("€112.00")], "md", "between"), Row([Text("Shipping"), Text("€4.90")], "md", "between"), Divider(), Row([Title("Total", 3), Title("€116.90", 3)], "md", "between")], "Your basket")])`
	},
	{
		name: 'Divider (what it does)',
		group: 'Layout',
		program: `root = Col([Caption("Content above the divider"), Divider(), Caption("Content below: a thin rule splits the two sections")])`
	},
	// ── Content ───────────────────────────────────────────────────────────────
	{
		name: 'Title',
		group: 'Content',
		program: `root = Col([Title("Quarterly report", 1), Title("Revenue", 2), Text("Revenue grew 12% on the previous quarter."), Title("Highlights", 3), Text("Two new enterprise customers signed in November.")])`
	},
	{
		name: 'Text',
		group: 'Content',
		program: `root = Col([Text("Your backup finished at 03:12 and took 14 minutes."), Text("3 files were skipped because they were open.", "warning"), Text("Restore tested successfully.", "success"), Text("Disk is 94% full.", "danger"), Text("Next backup tonight at 03:00.", "muted")])`
	},
	{
		name: 'Caption',
		group: 'Content',
		program: `root = Col([Stat("Bitcoin", "$94,210", "+2.4%"), Caption("Prices delayed by 15 minutes. Not financial advice.")])`
	},
	{
		name: 'Badge',
		group: 'Content',
		program: `root = Col([Row([Badge("Draft"), Badge("In review", "warning"), Badge("Approved", "success"), Badge("Blocked", "danger"), Badge("Archived", "muted")], "sm")])`
	},
	{
		name: 'Stat',
		group: 'Content',
		program: `root = Col([Grid([Stat("Revenue", "€1.24M", "+12%", "success"), Stat("Churn", "3.1%", "-0.4 pts", "success"), Stat("Support tickets", 418, "+31%", "danger"), Stat("NPS", 41)], 2)])`
	},
	{
		name: 'Stat (computed)',
		group: 'Content',
		program: `root = Col([Grid([Stat("Spent this month", @Format(@Sum(spend), 2, "currency", "EUR"), "of €1,500 budget"), Stat("Budget used", @Format(@Percent(@Sum(spend), 1500), 0, "percent"), null, @Sum(spend) > 1500 ? "danger" : "warning")], 2)])
spend = [412.5, 289.9, 120, 365.75, 84.2]`
	},
	{
		name: 'List',
		group: 'Content',
		program: `root = Col([Card([steps], "Reset your router"), Card([List(@Each(top, "s", ListItem(s.name, s.genre, s.plays + " plays")))], "Most played this week")])
steps = List([ListItem("Unplug the router", "Wait 30 seconds"), ListItem("Plug it back in", "The light blinks orange while it starts"), ListItem("Wait for a steady green light", "Usually 2–3 minutes")], true)
top = [{name: "Kerala", genre: "Bonobo · Electronic", plays: 23}, {name: "Holocene", genre: "Bon Iver · Indie", plays: 17}, {name: "Nightcall", genre: "Kavinsky · Synthwave", plays: 12}]`,
		note: 'An ordered list, and one built with @Each.'
	},
	{
		name: 'ListItem',
		group: 'Content',
		program: `root = Col([List([ListItem("Spotify Premium", "Renews 12 Dec", "€10.99"), ListItem("iCloud+ 200 GB", "Renews 19 Dec", "€2.99"), ListItem("Netflix Standard", "Renews 28 Dec", "€13.99"), ListItem("Gym membership")])])`
	},
	{
		name: 'Checklist',
		group: 'Content',
		program: `root = Col([Card([Text("Ready in 25 minutes, serves 2.")], "Pasta aglio e olio"), Checklist(["200 g spaghetti", "4 cloves garlic", "1 dried chilli", "4 tbsp olive oil", "Parsley"], "Ingredients"), Checklist(["Boil the pasta in salted water", "Fry the sliced garlic and chilli gently in the oil", "Toss the pasta with the oil and a splash of pasta water", "Finish with parsley"], "Steps")])`,
		note: 'Ticks are its own: no $variable per item. The count in the header follows them.'
	},
	{
		name: 'Table',
		group: 'Content',
		program: `root = Col([Table(["Plan", "Storage", "Users", "Price / month"], [["Starter", "100 GB", 1, "€4"], ["Team", "1 TB", 10, "€19"], ["Business", "5 TB", 50, "€79"], ["Enterprise", "Unlimited", "No limit", "Contact us"]])])`
	},
	{
		name: 'Table (from data)',
		group: 'Content',
		program: `root = Col([Table(["Country", "Visitors", "Share"], @Each(rows, "r", [r.country, @Format(r.visits, 0), @Format(@Percent(r.visits, @Sum(rows.visits)), 1, "percent")]))])
rows = [{country: "Germany", visits: 18240}, {country: "Portugal", visits: 9310}, {country: "France", visits: 7620}, {country: "Spain", visits: 4105}]`
	},
	{
		name: 'Link',
		group: 'Content',
		program: `root = Col([Text("Official docs and the release notes:"), Link("SvelteKit documentation", "https://svelte.dev/docs/kit"), Link("Svelte 5 release notes", "https://svelte.dev/blog/svelte-5-is-alive")])`
	},
	{
		name: 'Chart (bar)',
		group: 'Content',
		program: `root = Col([Chart("bar", ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], [{label: "Run (km)", data: [5, 7, 8, 4, 6, 12, 9]}, {label: "Bike (km)", data: [14, 22, 10, 18, 12, 26, 40]}], "Distance this week")])`
	},
	{
		name: 'Chart (line)',
		group: 'Content',
		program: `root = Col([Chart("line", ["Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], [{label: "Lisbon", data: [28, 28, 26, 22, 17, 15]}, {label: "Berlin", data: [24, 23, 19, 13, 7, 4]}], "Average high (°C)")])`
	},
	{
		name: 'Chart (area)',
		group: 'Content',
		program: `root = Col([Chart("area", @Each(@Range(1, 11), "y", "Y" + y), [{label: "Balance (€)", data: @Each(@Range(1, 11), "y", @Round(5000 * @Pow(1.06, y)))}], "€5,000 at 6% a year")])`,
		note: 'Labels and data from @Range.'
	},
	{
		name: 'Chart (pie)',
		group: 'Content',
		program: `root = Col([Chart("pie", ["Rent", "Groceries", "Transport", "Fun", "Savings"], [{data: [950, 380, 120, 210, 400]}], "Where the money goes")])`
	},
	// ── Inputs ────────────────────────────────────────────────────────────────
	{
		name: 'Button',
		group: 'Inputs',
		program: `root = Col([Text("Cups of coffee today: " + $cups), Row([add, more, docs, reset], "sm")])
$cups = 2
add = Button("Add a cup", @Set($cups, $cups + 1))
reset = Button("Reset", @Reset($cups), "ghost")
more = Button("Is that too much?", @ToAssistant("I've had " + $cups + " coffees today. Is that too much?"), "secondary")
docs = Button("Caffeine facts", @OpenUrl("https://en.wikipedia.org/wiki/Caffeine"), "outline")`,
		note: '@Set, @Reset, @ToAssistant and @OpenUrl; every variant.'
	},
	{
		name: 'Button (follow-ups)',
		group: 'Inputs',
		program: `root = Col([Text("Want me to go further?"), Row([Button("Make it vegetarian"), Button("Halve the recipe"), Button("Shopping list")], "sm")])`,
		note: 'Without an action a button sends its label as a message.'
	},
	{
		name: 'Slider',
		group: 'Inputs',
		program: `root = Col([Card([bill, tip, people], "Split the bill"), Grid([Stat("Tip", "€" + @Format($bill * $tip / 100, 2), $tip + "% of the bill (0–25%)"), Stat("Each pays", "€" + @Format($bill * (1 + $tip / 100) / $people, 2))], 2)])
$bill = 86
$tip = 10
$people = 3
bill = Slider($bill, 10, 300, 1, "Bill (€)")
tip = Slider($tip, 0, 25, 0.5, "Tip (%)")
people = Slider($people, 1, 12, 1, "People")`
	},
	{
		name: 'Select',
		group: 'Inputs',
		program: `root = Col([city, Text("Flights from Berlin to " + $city + " start at €" + @Find(fares, "city", $city).price + ".")])
$city = "Lisbon"
city = Select($city, ["Lisbon", "Rome", "Copenhagen", "Athens"], "Destination")
fares = [{city: "Lisbon", price: 89}, {city: "Rome", price: 64}, {city: "Copenhagen", price: 52}, {city: "Athens", price: 118}]`
	},
	{
		name: 'Input',
		group: 'Inputs',
		program: `root = Col([Card([name, email, Caption($email == "" ? "We never share your email." : "We’ll send the invite to " + $email + "."), Button("Send invite", @ToAssistant("Draft an invite for " + $name + " <" + $email + ">"))], "Invite a teammate")])
$name = "Ada Lovelace"
$email = ""
name = Input($name, "Full name", "Name")
email = Input($email, "name@company.com", "Email", "email")`
	},
	{
		name: 'Checkbox',
		group: 'Inputs',
		program: `root = Col([Card([vat, Stat("Total", "€" + @Format($vat ? 120 * 1.19 : 120, 2), $vat ? "incl. 19% VAT" : "excl. VAT")], "Invoice")])
$vat = true
vat = Checkbox($vat, "Include VAT")`,
		note: 'One bound yes/no; a list of things to tick off is a Checklist.'
	}
];
