# Media and layout

Use for styled HTML, videos, swipeable cards, banners and tiles (HtmlView, YouTube, Carousel, Box). Each program is complete; adapt it, keep the syntax.

## Styled HTML snippet

Uses the app theme through CSS variables (var(--primary), var(--chart-2)…): switch to dark mode to see it follow.

```openui
root = Col([card])
card = Card([view], "Receipt")
view = HtmlView("<style>table{width:100%}td:last-child{text-align:right}.total td{font-weight:600;color:var(--primary);border:0}.tag{margin-left:8px;background:var(--chart-2);color:var(--primary-foreground);border-radius:999px;padding:1px 8px;font-size:12px}.muted{color:var(--muted-foreground);margin:4px 10px 0;font-size:13px}</style><table><tr><td>Espresso ×2<span class='tag'>Daily</span></td><td>€5.00</td></tr><tr><td>Croissant</td><td>€2.80</td></tr><tr class='total'><td>Total</td><td>€7.80</td></tr></table><p class='muted'>Paid by card · <a href='https://example.com/receipts'>details</a></p>", null, "Café receipt")
```

## YouTube link

Nothing loads from YouTube until play is clicked.

```openui
root = Col([video])
video = YouTube("https://www.youtube.com/watch?v=jNQXAC9IVRw", "Me at the zoo")
```

## Carousel

```openui
root = Col([Title("Lisbon day trips", 3), trips])
trips = Carousel([sintra, cascais, setubal, obidos], 220)
sintra = Card([Text("Palaces and misty hills, 40 min by train."), Badge("Half day", "success")], "Sintra")
cascais = Card([Text("Beaches and a seaside promenade."), Badge("Easy", "success")], "Cascais")
setubal = Card([Text("Dolphins in the Sado estuary."), Badge("Full day", "warning")], "Setúbal")
obidos = Card([Text("Walled medieval town, cherry liqueur."), Badge("Full day", "warning")], "Óbidos")
```

## Box

```openui
root = Col([header, tiles])
header = Box([Icon("sparkles", "md", "primary"), Title("Weekend plan", 3), Spacer(), Badge("3 stops", "muted")], "row", 2)
tiles = Box([morning, afternoon], "row", 3, null, null, null, null, null, null, null, "stretch", null, true)
morning = Box([Label("Morning"), Text("Farmers market and coffee at the harbour.")], "col", 1, 4, "muted", "lg", false, null, null, 1)
afternoon = Box([Label("Afternoon"), Text("Coastal walk to the lighthouse, 6 km.")], "col", 1, 4, "info", "lg", false, null, null, 1)
```
