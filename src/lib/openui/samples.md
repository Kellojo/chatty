# OpenUI samples to try by hand

Each sample has a prompt to send as is, and a reference program. To see a
program render without depending on the model, send
"Reply with exactly this, nothing else:" followed by the fenced block.
Every ```openui block here is parsed and evaluated by `samples.spec.ts`.

## 1. Mortgage calculator ($variables, Slider, expressions, library functions)

Prompt: _"Make me a small calculator for a €200k mortgage: let me pick the rate and the years."_

```openui
root = Col([card])
$rate = 3.5
$years = 25
card = Card([rate, years, stats], "Mortgage", "€200,000 loan")
rate = Slider($rate, 0.5, 8, 0.1, "Interest rate (%)")
years = Slider($years, 5, 35, 1, "Years")
stats = Grid([monthly, total], 2)
monthly = Stat("Monthly payment", "€" + @Format(200000 * ($rate / 1200) / (1 - @Pow(1 + $rate / 1200, 0 - $years * 12)), 0))
total = Stat("Payments", $years * 12)
```

## 2. Compound growth (@Each over @Range)

Prompt: _"Show how €1,000 grows at 5% a year; let me choose how many years (1–15)."_

```openui
root = Col([years, list])
$years = 5
years = Slider($years, 1, 15, 1, "Years")
list = List(@Each(@Range(1, $years + 1), "y", ListItem("Year " + y, null, "€" + @Format(1000 * @Pow(1.05, y), 0))))
```

## 3. Buttons: @Set, @Reset, @ToAssistant

Prompt: _"Give me a quick mood check-in with buttons."_

```openui
root = Col([card, ask])
$mood = "not set"
card = Card([status, buttons], "Check-in")
status = Text("Mood: " + $mood)
buttons = Row([good, meh, reset])
good = Button("Good", @Set($mood, "good"))
meh = Button("Meh", @Set($mood, "meh"), "secondary")
reset = Button("Reset", @Reset($mood), "ghost")
ask = Button("Cheer me up", @ToAssistant("Suggest something to lift my mood"))
```

"Cheer me up" sends a chat message as you (only inside a chat view; a Button
without an action sends its own label).

## 4. Dashboard and widgets

Prompt: _"Summarize these numbers as a small dashboard: revenue €1.2M (+12%), churn 3.1% (down 0.4 pts), NPS 41, monthly revenue Jan–Apr 210, 260, 300, 410 k€."_

```openui
root = Col([kpis, chart])
kpis = Grid([Stat("Revenue", "€1.2M", "+12%"), Stat("Churn", "3.1%", "-0.4 pts", "success"), Stat("NPS", 41)], 3)
chart = Chart("line", ["Jan", "Feb", "Mar", "Apr"], [{label: "Revenue (k€)", data: [210, 260, 300, 410]}], "Revenue by month")
```

Tool-fed widgets (need the matching tools enabled). `@Tool("name")` is the reply's latest result of that tool, filled in by the app, so the model never retypes the JSON:

- _"What's the weather in Lisbon?"_ → `root = Col([Weather(@Tool("get_weather"))])`
- _"What's 15% of 80?"_ → `Calc(@Tool("calculate"))`
- _"What time is it in Tokyo?"_ → `Clock(@Tool("now"))`; several cities: `Clock({zones: [{label: "Tokyo", tz: "Asia/Tokyo"}, {label: "New York", tz: "America/New_York"}]})`
- _"Remember that I'm vegetarian"_ → `Memory()` (the reply's memory writes)
- _"Which chats were about the trip?"_ → `Chats(@Tool("search_chats"), "Trip planning")`
- _"Good ramen near Alexanderplatz?"_ → `Map([…markers…], "Ramen")`
- _"Search the web for …"_ → an answer citing [1], [2], ending with `Links(["https://…", …])`
