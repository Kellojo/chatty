# Drawing

Use for custom diagrams, flows, gauges, sparklines or illustrations drawn with Svg shapes. Each program is complete; adapt it, keep the syntax.

## Bar diagram

```openui
root = Col([card])
card = Card([chart], "Rainfall", "mm per month")
chart = Svg([axis, jan, feb, mar, apr, v1, v2, v3, v4, l1, l2, l3, l4], "0 0 520 200", "Rainfall bars for January to April")
axis = Line(20, 170, 500, 170, "muted", 1, 0.5)
jan = Rect(45, 70, 70, 100, "chart1", null, null, null, 4)
feb = Rect(165, 95, 70, 75, "chart1", null, null, null, 4)
mar = Rect(285, 30, 70, 140, "chart2", null, null, null, 4)
apr = Rect(405, 120, 70, 50, "chart1", null, null, null, 4)
v1 = SvgText("62", 80, 62, null, "muted", "middle")
v2 = SvgText("47", 200, 87, null, "muted", "middle")
v3 = SvgText("88", 320, 22, null, "fg", "middle", "semibold")
v4 = SvgText("31", 440, 112, null, "muted", "middle")
l1 = SvgText("Jan", 80, 190, null, "muted", "middle")
l2 = SvgText("Feb", 200, 190, null, "muted", "middle")
l3 = SvgText("Mar", 320, 190, null, "muted", "middle")
l4 = SvgText("Apr", 440, 190, null, "muted", "middle")
```

## Flow diagram

```openui
root = Col([card])
card = Card([flow], "How a request is served")
flow = Svg([a, b, c, ta, tb, tc, p1, p2, h1, h2], "0 0 300 70", "Browser to server to database")
a = Rect(5, 15, 80, 40, "surface", "border", 1, null, 8)
b = Rect(110, 15, 80, 40, "surface", "primary", 2, null, 8)
c = Rect(215, 15, 80, 40, "surface", "border", 1, null, 8)
ta = SvgText("Browser", 45, 39, 11, "fg", "middle", "medium")
tb = SvgText("Server", 150, 39, 11, "fg", "middle", "semibold")
tc = SvgText("Database", 255, 39, 11, "fg", "middle", "medium")
p1 = Path("M 85 35 L 104 35", null, "fg", 1.5, 0.6)
p2 = Path("M 190 35 L 209 35", null, "fg", 1.5, 0.6)
h1 = Polygon("110,35 103,31 103,39", "fg", null, null, 0.6)
h2 = Polygon("215,35 208,31 208,39", "fg", null, null, 0.6)
```

## Clock face with a movable hand

G transform from a $variable: the slider turns the minute hand.

```openui
root = Col([card])
$minutes = 20
card = Card([face, slider], "Minute hand", "Drag the slider to turn it")
face = Svg([dial, ticks, hour, minute, hub, twelve], "0 0 100 100", "Clock face", 200)
dial = Circle(50, 50, 46, null, "border", 2)
ticks = G([Line(50, 6, 50, 12, "muted"), Line(94, 50, 88, 50, "muted"), Line(50, 94, 50, 88, "muted"), Line(6, 50, 12, 50, "muted")])
hour = G([Line(50, 50, 50, 28, "fg", 4)], "rotate(" + $minutes / 2 + " 50 50)")
minute = G([Line(50, 50, 50, 16, "primary", 2)], "rotate(" + $minutes * 6 + " 50 50)")
hub = Circle(50, 50, 3, "fg")
twelve = SvgText("12", 50, 22, 8, "muted", "middle", "semibold")
slider = Slider($minutes, 0, 59, 1, "Minutes past twelve")
```

## Sparkline

```openui
root = Col([card])
card = Card([spark], "Weekly visitors")
spark = Svg([area, trend, last], "-4 -4 408 48", "Visitors rising over the week")
area = Polygon("0,40 0,30 57,26 114,28 171,18 229,20 286,10 343,12 400,4 400,40", "chart1", null, null, 0.18)
trend = Polyline("0,30 57,26 114,28 171,18 229,20 286,10 343,12 400,4", null, "chart1", 2)
last = Circle(400, 4, 3, "chart1")
```
