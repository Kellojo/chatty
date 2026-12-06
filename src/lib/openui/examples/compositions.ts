/**
 * Larger programs that mix components across groups, the way a capable model
 * answers real chat requests, for the review gallery. The weather dashboard
 * reads `@Tool("get_weather")` and `@Tool("now")` from `widgetToolResults`
 * (`widgets.ts`). `examples.spec.ts` parses and evaluates each one.
 */
export const compositionExamples: {
	name: string;
	group: string;
	program: string;
	note?: string;
}[] = [
	{
		name: 'Trip planner',
		group: 'Compositions',
		note: 'Prompt: “Plan 4 days in Lisbon for me, 18–21 Dec, with a couple of evening events.”',
		program: `root = Col([header, days, map, events, budget, followups])
header = Col([Title("Lisbon, 18–21 December"), Row([Badge("4 days", "muted"), Badge("Mild, ~15 °C", "success"), Badge("Rain likely Sun", "warning")], "sm")], "sm")
days = Grid(@Each(plan, "d", Card([Text(d.text), Row(@Each(d.tags, "t", Badge(t, "muted")), "sm")], d.title, @FormatDate(d.date, "long"))), 2)
plan = [{title: "Alfama & the castle", date: "2026-12-18", text: "Land 10:35, drop bags, tram 28 up to São Jorge castle for the view at sunset.", tags: ["Walking", "Views"]}, {title: "Belém", date: "2026-12-19", text: "Jerónimos monastery in the morning, pastéis de Belém, MAAT along the river.", tags: ["Museums", "Food"]}, {title: "Sintra day trip", date: "2026-12-20", text: "40 min by train from Rossio. Pena Palace first, before the crowds.", tags: ["Day trip", "Rain jacket"]}, {title: "LX Factory & Bairro Alto", date: "2026-12-21", text: "Bookshops and brunch at LX Factory, miradouros in the afternoon, flight at 19:20.", tags: ["Easy", "Shopping"]}]
map = Map([{name: "Castelo de São Jorge", lat: 38.7139, lng: -9.1335, address: "R. de Santa Cruz do Castelo", rating: 4.5, notes: "Day 1, sunset"}, {name: "Mosteiro dos Jerónimos", lat: 38.6979, lng: -9.2068, address: "Praça do Império", rating: 4.7, website: "https://www.museusemonumentos.pt", notes: "Day 2, book ahead"}, {name: "Palácio da Pena", lat: 38.7876, lng: -9.3906, address: "Estrada da Pena, Sintra", rating: 4.6, notes: "Day 3"}, {name: "LX Factory", lat: 38.7036, lng: -9.1785, address: "R. Rodrigues de Faria 103", rating: 4.5, notes: "Day 4"}], "Where you’ll be")
events = Events([{title: "Fado at Clube de Fado", start: "2026-12-18T21:00", venue: "Clube de Fado", city: "Lisbon", price: "€25", status: "few"}, {title: "Wonderland Lisboa", start: "2026-12-19", venue: "Parque Eduardo VII", city: "Lisbon", status: "free", notes: "Christmas market and ice rink"}, {title: "Gulbenkian Orchestra: Messiah", start: "2026-12-20T19:00", end: "2026-12-20T21:30", venue: "Grande Auditório Gulbenkian", city: "Lisbon", price: "€18–45"}], "Evenings")
costs = [{item: "Hotel, 3 nights", eur: 390}, {item: "Food", eur: 220}, {item: "Transport", eur: 45}, {item: "Tickets", eur: 96}]
budget = Card([List(@Each(costs, "c", ListItem(c.item, null, "€" + c.eur))), Divider(), Row([Text("Total"), Title("€" + @Format(@Sum(costs.eur), 0), 3)], "md", "between")], "Rough budget for two", "Estimates, flights not included")
followups = Col([Divider(), Row([Button("Swap Sintra for Cascais"), Button("Find restaurants near each stop"), Button("Add it to my calendar", @ToAssistant("Add the Lisbon itinerary for 18–21 Dec to my calendar"), "outline")], "sm")])`
	},
	{
		name: 'Mortgage calculator',
		group: 'Compositions',
		note: 'Prompt: “Help me see what a €350k flat would cost me per month.”',
		program: `root = Col([inputs, kpis, chart, table])
$price = 350000
$down = 70000
$rate = 3.6
$years = 30
inputs = Card([Slider($price, 100000, 1000000, 5000, "Price (€)"), Slider($down, 0, $price, 5000, "Down payment (€)"), Slider($rate, 0.5, 8, 0.1, "Interest rate (% a year)"), Slider($years, 5, 35, 1, "Term (years)")], "Your loan")
loan = $price - $down
monthly = @Payment(loan, $rate / 12, $years * 12)
kpis = Grid([Stat("Monthly payment", @Format(monthly, 0, "currency", "EUR")), Stat("Loan", @Format(loan, 0, "currency", "EUR"), @Format(@Percent(loan, $price), 0, "percent") + " of price"), Stat("Total interest", @Format(monthly * $years * 12 - loan, 0, "compact", "EUR"), null, "warning"), Stat("Total paid", @Format(monthly * $years * 12 + $down, 0, "compact", "EUR"))], 2)
r = $rate / 1200
chart = Chart("area", @Each(@Range(0, $years + 1, 5), "y", "Y" + y), [{label: "Remaining balance (€)", data: @Each(@Range(0, $years + 1, 5), "y", @Round(loan * @Pow(1 + r, y * 12) - monthly * (@Pow(1 + r, y * 12) - 1) / r))}], "Balance over time")
table = Table(["After", "Balance", "Paid so far"], @Each(@Range(5, $years + 1, 5), "y", [@Plural(y, "year"), @Format(loan * @Pow(1 + r, y * 12) - monthly * (@Pow(1 + r, y * 12) - 1) / r, 0, "currency", "EUR"), @Format(monthly * y * 12, 0, "currency", "EUR")]))`
	},
	{
		name: 'Quiz',
		group: 'Compositions',
		note: 'Prompt: “Quiz me on the chemical symbols of metals.”',
		program: `root = Col([Title("Chemical symbols", 2), Caption("Flip the cards to revise, then answer below."), cards, Card([q1, q2, q3], "Questions"), Card([result, again], "Your score"), Celebration(score == 3)])
cards = Grid([Flashcard("Au", "Gold", "From the Latin aurum"), Flashcard("Ag", "Silver", "From the Latin argentum"), Flashcard("Fe", "Iron", "From the Latin ferrum"), Flashcard("Pb", "Lead", "From the Latin plumbum")], 2)
$q1 = ""
$q2 = ""
$q3 = ""
q1 = RadioGroup($q1, ["Ag", "Au", "Gd"], "1. Gold is…", "pills")
q2 = RadioGroup($q2, ["Ir", "Fe", "In"], "2. Iron is…", "pills")
q3 = RadioGroup($q3, ["Copper", "Lead", "Tin"], "3. Pb stands for…", "pills")
score = ($q1 == "Au" ? 1 : 0) + ($q2 == "Fe" ? 1 : 0) + ($q3 == "Lead" ? 1 : 0)
answered = ($q1 != "" ? 1 : 0) + ($q2 != "" ? 1 : 0) + ($q3 != "" ? 1 : 0)
result = Col([Title(score + " / 3 correct", 3), Text(score == 3 ? "Perfect — all three right!" : answered == 3 ? "Close! Check the cards and try again." : "Keep going: " + @Plural(3 - answered, "question") + " left.", score == 3 ? "success" : "muted")], "sm")
again = Row([Button("Start over", @Reset($q1, $q2, $q3), "outline"), Button("Harder questions", @ToAssistant("Quiz me again with harder chemical symbols"))], "sm")`
	},
	{
		name: 'Recipe',
		group: 'Compositions',
		note: 'Prompt: “A simple tomato pasta for tonight, with a timer.”',
		program: `root = Col([Title("Tomato & basil pasta", 2), Row([Badge("25 min", "muted"), Badge("Vegetarian", "success"), Badge(@Plural($servings, "serving"), "muted")], "sm"), Card([servings, ingredients], "Ingredients"), Card([s1, s2, s3, s4, s5, progress], "Steps"), Card([Timer($simmer, "Simmer the sauce"), Col([Caption("Set time"), Row([Button("10 min", @Set($simmer, 600), "outline"), Button("15 min", @Set($simmer, 900), "outline")], "sm")], "sm")]), Celebration(done == 5)])
$servings = 2
$simmer = 900
$s1 = false
$s2 = false
$s3 = false
$s4 = false
$s5 = false
servings = Slider($servings, 1, 8, 1, "Servings")
items = [{name: "Spaghetti", qty: 100, unit: "g", units: "g"}, {name: "Tinned tomatoes", qty: 200, unit: "g", units: "g"}, {name: "Garlic", qty: 1, unit: "clove", units: "cloves"}, {name: "Olive oil", qty: 1, unit: "tbsp", units: "tbsp"}, {name: "Fresh basil", qty: 4, unit: "leaf", units: "leaves"}, {name: "Parmesan", qty: 20, unit: "g", units: "g"}]
ingredients = List(@Each(items, "i", ListItem(i.name, null, @Plural(@Round(i.qty * $servings), i.unit, i.units))))
s1 = Checkbox($s1, "Bring a large pot of salted water to the boil")
s2 = Checkbox($s2, "Fry the sliced garlic in olive oil for 1 minute")
s3 = Checkbox($s3, "Add the tomatoes and simmer for 15 minutes")
s4 = Checkbox($s4, "Cook the pasta 1 minute less than the packet says")
s5 = Checkbox($s5, "Toss with the sauce, basil and a splash of pasta water")
done = @Count(@Filter([$s1, $s2, $s3, $s4, $s5], "", "==", true))
progress = Caption(done + " of 5 steps done" + ($simmer == 0 ? " · the sauce is ready" : ""))`
	},
	{
		name: 'Data explainer',
		group: 'Compositions',
		note: 'Prompt: “Explain standard deviation with an example.”',
		program: `root = Col([Title("Standard deviation", 2), intro, Card([formula, Caption("μ is the mean, N the number of values.")], "The formula"), Card([curve], "Within one σ: about 68% of a normal distribution"), Card([Table(["Value", "Distance from mean", "Squared"], @Each(scores, "x", [x, @Round(x - st.mean, 1), @Round(@Pow(x - st.mean, 2), 1)]))], "Worked example: quiz scores"), Grid([Stat("Mean", @Round(st.mean, 1)), Stat("σ", @Round(st.stdev, 2))], 2), Card([code], "In Python"), Quote("A small σ means the values sit close to the mean; a large one means they are spread out.")])
intro = Markdown("**Standard deviation** (σ) measures how far values typically are from their average.\\n\\n1. Find the mean.\\n2. Square each value's distance from it.\\n3. Average those squares and take the square root.")
formula = Math("\\\\sigma = \\\\sqrt{\\\\frac{1}{N} \\\\sum_{i=1}^{N} (x_i - \\\\mu)^2}")
scores = [6, 7, 7, 8, 9, 10, 9]
st = @Stats(scores)
curve = Svg([band, Path("M 10 110 C 70 110 90 15 150 15 C 210 15 230 110 290 110", null, "primary", 2.5), Line(150, 15, 150, 110, "muted", 1), Line(10, 110, 290, 110, "border", 1), SvgText("μ", 150, 124, 11, "fg", "middle", "semibold"), SvgText("μ − σ", 100, 124, 10, "muted", "middle"), SvgText("μ + σ", 200, 124, 10, "muted", "middle"), SvgText("68%", 150, 80, 12, "primary", "middle", "semibold")], "0 0 300 130", "Bell curve with the band one standard deviation either side of the mean shaded")
band = Rect(100, 15, 100, 95, "primary", null, null, 0.12)
code = Code("import statistics\\n\\nscores = [6, 7, 7, 8, 9, 10, 9]\\nprint(statistics.pstdev(scores))  # 1.31", "python")`
	},
	{
		name: 'Product comparison',
		group: 'Compositions',
		note: 'Prompt: “Compare the Pixel 10, iPhone 17 and Galaxy S26.” The segmented control swaps the view.',
		program: `root = Col([Title("Phones compared", 2), Row([view, sort], "md", "between"), body, pick])
$view = "table"
$sort = "price"
view = SegmentedControl($view, [{value: "table", label: "Table"}, {value: "cards", label: "Cards"}, {value: "chart", label: "Chart"}])
sort = Select($sort, [{value: "price", label: "Sort by price"}, {value: "battery", label: "Sort by battery"}, {value: "camera", label: "Sort by camera"}])
phones = [{name: "Pixel 10", price: 899, battery: 31, camera: 4.6, os: "Android", best: "Photos"}, {name: "iPhone 17", price: 999, battery: 27, camera: 4.7, os: "iOS", best: "Video"}, {name: "Galaxy S26", price: 949, battery: 29, camera: 4.4, os: "Android", best: "Screen"}]
sorted = @Sort(phones, $sort, $sort == "price" ? "asc" : "desc")
table = Table(["Phone", "Price", "Battery (h)", "Camera", "OS"], @Each(sorted, "p", [p.name, @Format(p.price, 0, "currency", "EUR"), p.battery, p.camera + " / 5", p.os]))
cards = Grid(@Each(sorted, "p", Card([Stat("Price", @Format(p.price, 0, "currency", "EUR")), Text(p.battery + " h battery · camera " + p.camera + "/5"), Badge("Best for " + p.best, "success")], p.name, p.os)), 3)
chart = Chart("bar", @Each(sorted, "p", p.name), [{label: "Battery (h)", data: @Each(sorted, "p", p.battery)}, {label: "Camera × 5", data: @Each(sorted, "p", p.camera * 5)}], "Battery and camera")
body = $view == "table" ? table : $view == "cards" ? cards : chart
cheapest = @First(@Sort(phones, "price"))
pick = Card([Text("Cheapest is the " + cheapest.name + " at " + @Format(cheapest.price, 0, "currency", "EUR") + "; the iPhone costs " + @Format(@Change(999, cheapest.price), 0, "percent") + " more."), Button("Which one should I buy?", @ToAssistant("Given this comparison, which phone should I buy for photos and battery life?"))], "Quick take", "Based on list prices")`
	},
	{
		name: 'Habit tracker',
		group: 'Compositions',
		note: 'Prompt: “Track my daily habits: water, reading, a walk and meditation.”',
		program: `root = Col([Title("Today’s habits", 2), Grid([Stat("Streak", @Plural(streak, "day"), allDone ? "+1 today" : "finish all 4 to extend", allDone ? "success" : "muted"), Stat("Done today", done + " / 4", null, allDone ? "success" : "default"), Stat("Last 14 days", @Format(@Avg(history), 1) + " / day")], 3), Card([water, read, walk, meditate], @FormatDate("2026-12-05", "long")), chart, Celebration(allDone)])
$water = true
$read = false
$walk = true
$meditate = false
water = Checkbox($water, "Drink 2 litres of water")
read = Checkbox($read, "Read 20 pages")
walk = Checkbox($walk, "Walk 30 minutes")
meditate = Checkbox($meditate, "Meditate 10 minutes")
done = @Count(@Filter([$water, $read, $walk, $meditate], "", "==", true))
allDone = done == 4
streak = 6 + (allDone ? 1 : 0)
history = [2, 3, 1, 2, 3, 4, 2, 3, 4, 4, 4, 4, 4, 4]
chart = Chart("bar", @Concat(@Each(@Range(-14, 0), "i", @FormatDate(@AddDays("2026-12-05", i), "weekday")), ["Today"]), [{label: "Habits done", data: @Append(history, done)}], "Last two weeks")`
	},
	{
		name: 'Weekly plan',
		group: 'Compositions',
		note: 'Prompt: “Help me plan next week around my half-marathon training.”',
		program: `root = Col([Title("Your training week", 2), Col([start, total], "sm"), Col([week, Card([form], "Adjust the plan")], "lg")])
$start = "2026-12-07"
start = DatePicker($start, "Week starting", "2026-12-05")
plan = [{offset: 0, focus: "Easy run", km: 6, note: "Zone 2, chatty pace"}, {offset: 1, focus: "Strength", km: 0, note: "Squats, lunges, core"}, {offset: 2, focus: "Intervals", km: 8, note: "6 × 800 m at 5k pace"}, {offset: 3, focus: "Rest", km: 0, note: "Stretch, early night"}, {offset: 4, focus: "Tempo", km: 7, note: "3 km at half-marathon pace"}, {offset: 5, focus: "Long run", km: 16, note: "Practice your gels"}, {offset: 6, focus: "Recovery", km: 4, note: "Very easy, or a walk"}]
week = Carousel(@Each(plan, "d", Card([Badge(d.km > 0 ? d.km + " km" : "No run", d.km >= 10 ? "warning" : d.km > 0 ? "success" : "muted"), Text(d.focus), Caption(d.note)], @FormatDate(@AddDays($start, d.offset), "weekday"), @FormatDate(@AddDays($start, d.offset), "short"))), 170)
total = Caption("Total: " + @Sum(plan.km) + " km, " + @Count(@Filter(plan, "km", ">", 0)) + " runs · race day is " + @DaysBetween($start, "2027-01-18") + " days after the week starts")
$hours = 5
$goal = "Finish under 1:50"
$busy = ""
form = Form([Grid([Input($goal, "e.g. finish under 2 hours", "Race goal"), Slider($hours, 2, 12, 1, "Hours available")], 2), RadioGroup($level, ["beginner", "intermediate", "advanced"], "Level", "pills"), TextArea($busy, "Busy days", "Wednesday evening is out…", 2)], @ToAssistant("Adjust my training week starting " + $start + ": goal " + $goal + ", " + $hours + " hours, " + $level + " level. Busy: " + @Default($busy, "nothing")), "Update my week")
$level = "intermediate"`
	},
	{
		name: 'Weather and calendar dashboard',
		group: 'Compositions',
		note: 'Prompt: “What’s my day looking like?” after get_weather and now ran (fixtures: widgetToolResults).',
		program: `root = Col([header, Weather(@Tool("get_weather")), kpis, advice, chart, Grid([Events(agenda, "Today"), Todos(todos, "Due soon")], 2)])
w = @Tool("get_weather")
header = Row([Title("Good morning", 2), Badge(@FormatDate(@Tool("now").iso, "datetime"), "muted")], "md", "between")
rainy = @Filter(w.daily, "precipProb", ">=", 50)
kpis = Grid([Stat("Now", @Round(w.current.temp) + w.units.temp, "feels " + @Round(w.current.feels) + w.units.temp), Stat("Warmest day", @Round(@Max(w.daily.tmax)) + w.units.temp), Stat("Rainy days", @Count(rainy) + " of " + @Count(w.daily), null, @Count(rainy) > 0 ? "warning" : "success"), Stat("Wind", @Round(w.current.wind) + " " + w.units.wind)], 4)
wet = @Count(rainy) > 0
advice = Box([Icon(wet ? "cloud-rain" : "sun", "sm", wet ? "warning" : "success"), Text(wet ? "Take an umbrella on " + @Join(@Each(rainy, "d", @FormatDate(d.date, "weekday")), " and ") + "." : "No rain expected this week.")], "row", 2, 3, wet ? "warning" : "success", "lg")
chart = Chart("line", @Each(w.daily, "d", @FormatDate(d.date, "weekday")), [{label: "High", data: w.daily.tmax}, {label: "Low", data: w.daily.tmin}], "Next " + @Count(w.daily) + " days in " + w.location.name)
agenda = [{title: "Stand-up", start: "2026-12-05T09:30", end: "2026-12-05T09:45", calendar: "Work", color: "#3b82f6"}, {title: "Lunch with Sam", start: "2026-12-05T12:30", end: "2026-12-05T13:30", venue: "Time Out Market", calendar: "Personal", color: "#22c55e"}, {title: "Climbing", start: "2026-12-05T18:00", end: "2026-12-05T20:00", venue: "Fábrica de Escalada", calendar: "Personal", color: "#22c55e"}]
todos = [{title: "Pick up dry cleaning", due: "2026-12-05T17:00", priority: "medium"}, {title: "Book airport transfer", due: "2026-12-10", priority: "high", flagged: true, list: "Lisbon trip"}, {title: "Call the landlord", due: "2026-12-06"}]`
	},
	{
		name: 'Stress test',
		group: 'Compositions',
		note: 'Deep nesting, long unbroken text, many items and wide tables: nothing should overflow the chat column.',
		program: `root = Col([Title("An exceptionally long title that keeps going to check that headings wrap cleanly instead of overflowing the chat column on narrow phones", 1), longText, unbroken, nested, Title("40 items", 3), List(@Each(@Range(1, 41), "i", ListItem("Item " + @Pad(i, 2) + ": " + (i % 4 == 2 ? "a very long description that wraps onto a second line on small screens" : "apples"), i % 3 == 0 ? "Every third item has a description that is long enough to wrap at least once" : null, "€" + @Format(i * 1.5, 2))), true), badges, wide, grouped, chart, Grid(@Each(@Range(1, 7), "i", Stat("A rather long statistic label number " + i, @Format(i * 123456.789, 2), i % 2 == 0 ? "+" + i + "%" : "-" + i + "%", i % 2 == 0 ? "success" : "danger")), 6), Row(@Each(@Range(1, 13), "i", Button("Option " + i, @Set($picked, i), i == $picked ? "default" : "outline")), "sm"), Caption("Picked " + $picked)])
$picked = 3
longText = Text(@Join(@Each(@Range(0, 12), "i", "This sentence is repeated to make one very long paragraph."), " "))
unbroken = Card([Text("Supercalifragilisticexpialidocious-pneumonoultramicroscopicsilicovolcanoconiosis-antidisestablishmentarianism-floccinaucinihilipilification"), Link("https://example.com/a/very/long/path/that/never/breaks/because/it/has/no/spaces/at/all/and/keeps/going/and/going?query=string&with=many&parameters=true", "https://example.com/a/very/long/path/that/never/breaks/because/it/has/no/spaces/at/all/and/keeps/going/and/going?query=string&with=many&parameters=true")], "Unbroken strings")
nested = Card([Col([Card([Grid([Card([Box([Box([Box([Text("Six levels deep, still readable."), Row([Badge("deep", "warning"), Icon("star", "sm", "warning")], "sm")], "col", 1, 2, "muted", "md")], "col", 1, 2, "card", "md", true)], "col", 2, 3, "info", "lg")], "Inner card"), Card([Popover("Details", [Text("A popover inside a nested grid."), Caption("It should not be clipped.")])], "Neighbour")], 2)], "Middle card", "With a subtitle that is also fairly long"), Card([Text("Side")], "Side")])], "Outer card")
badges = Row(@Each(@Range(1, 21), "i", Badge("tag-" + i, i % 5 == 0 ? "danger" : i % 2 == 0 ? "success" : "muted")), "sm")
wide = Table(["#", "Name", "Email", "Country", "Plan", "Seats", "MRR", "Signed up"], @Each(@Range(1, 26), "i", [i, "Customer with a long name " + i, "customer" + i + "@a-very-long-domain-name.example.com", i % 3 == 0 ? "United States of America" : i % 3 == 1 ? "Germany" : "Japan", i % 3 == 0 ? "Enterprise" : "Team", i * 4, @Format(i * 89.5, 2, "currency", "EUR"), @FormatDate(@AddDays("2026-01-01", i * 11), "short")]))
sales = @Each(@Range(1, 31), "i", {region: i % 4 == 0 ? "North" : i % 4 == 1 ? "South" : i % 4 == 2 ? "East" : "West", amount: i * 37 % 200 + 20})
grouped = Table(["Region", "Total"], @Each(@Sort(@GroupBy(sales, "region", "amount"), "value", "desc"), "g", [g.key, @Format(g.value, 0)]))
chart = Chart("bar", @Each(@Range(1, 31), "i", "Day " + i), [{label: "Orders", data: @Each(@Range(1, 31), "i", i * 37 % 200 + 20)}, {label: "Returns", data: @Each(@Range(1, 31), "i", i * 13 % 40)}], "30 bars with two series")`
	}
];
