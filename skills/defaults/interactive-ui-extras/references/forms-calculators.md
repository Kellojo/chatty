# Forms and calculators

Use for forms to fill in, calculators, date math (days until), date ranges and switchable views (Form, DatePicker, SegmentedControl, finance and date functions). Each program is complete; adapt it, keep the syntax.

## Form

In a Card the Form fills it. Enter in the name field submits too.

```openui
root = Col([Card([form], "Book a table", "Tonight or later this week")])
$name = ""
$guests = 2
$date = ""
$diet = "none"
$notes = ""
form = Form([Input($name, "Your name", "Name"), Slider($guests, 1, 8, 1, "Guests"), DatePicker($date, "Date"), RadioGroup($diet, ["none", "vegetarian", "vegan"], "Diet", "pills"), TextArea($notes, "Anything else?", "Allergies, seating…")], @ToAssistant("Book a table for " + $name + ": " + $guests + " guests on " + $date + ", diet: " + $diet + ". " + $notes), "Book table")
```

## Mortgage calculator

Prompt: “Help me see what a €350k flat would cost me per month.”

```openui
root = Col([inputs, kpis, chart, table])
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
table = Table(["After", "Balance", "Paid so far"], @Each(@Range(5, $years + 1, 5), "y", [@Plural(y, "year"), @Format(loan * @Pow(1 + r, y * 12) - monthly * (@Pow(1 + r, y * 12) - 1) / r, 0, "currency", "EUR"), @Format(monthly * y * 12, 0, "currency", "EUR")]))
```

## DatePicker

```openui
root = Col([card])
$checkin = "2026-12-18"
$checkout = "2026-12-21"
card = Card([Grid([from, to], 2), Caption(@FormatDate($checkin, "short") + " – " + @FormatDate($checkout, "short") + " · " + @Plural(@DaysBetween($checkin, $checkout), "night"))], "Your stay")
from = DatePicker($checkin, "Check-in", "2026-12-05", "2027-06-30")
to = DatePicker($checkout, "Check-out", $checkin)
```

## Product comparison

Prompt: “Compare the Pixel 10, iPhone 17 and Galaxy S26.” The segmented control swaps the view.

```openui
root = Col([Title("Phones compared", 2), Row([view, sort], "md", "between"), body, pick])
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
pick = Card([Text("Cheapest is the " + cheapest.name + " at " + @Format(cheapest.price, 0, "currency", "EUR") + "; the iPhone costs " + @Format(@Change(999, cheapest.price), 0, "percent") + " more."), Button("Which one should I buy?", @ToAssistant("Given this comparison, which phone should I buy for photos and battery life?"))], "Quick take", "Based on list prices")
```
