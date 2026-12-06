/**
 * Complete programs for the Drawing and Media components, one or two per
 * component, for the review gallery. Each one parses and evaluates without
 * errors (`drawing-media.spec.ts`).
 */
export const drawingMediaExamples: {
	name: string;
	group: string;
	program: string;
	note?: string;
}[] = [
	{
		name: 'Bar diagram',
		group: 'Drawing',
		program: `root = Col([card])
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
l4 = SvgText("Apr", 440, 190, null, "muted", "middle")`
	},
	{
		name: 'Clock face with a movable hand',
		group: 'Drawing',
		note: 'G transform from a $variable: the slider turns the minute hand.',
		program: `root = Col([card])
$minutes = 20
card = Card([face, slider], "Minute hand", "Drag the slider to turn it")
face = Svg([dial, ticks, hour, minute, hub, twelve], "0 0 100 100", "Clock face", 200)
dial = Circle(50, 50, 46, null, "border", 2)
ticks = G([Line(50, 6, 50, 12, "muted"), Line(94, 50, 88, 50, "muted"), Line(50, 94, 50, 88, "muted"), Line(6, 50, 12, 50, "muted")])
hour = G([Line(50, 50, 50, 28, "fg", 4)], "rotate(" + $minutes / 2 + " 50 50)")
minute = G([Line(50, 50, 50, 16, "primary", 2)], "rotate(" + $minutes * 6 + " 50 50)")
hub = Circle(50, 50, 3, "fg")
twelve = SvgText("12", 50, 22, 8, "muted", "middle", "semibold")
slider = Slider($minutes, 0, 59, 1, "Minutes past twelve")`
	},
	{
		name: 'Flow diagram',
		group: 'Drawing',
		program: `root = Col([card])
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
h2 = Polygon("215,35 208,31 208,39", "fg", null, null, 0.6)`
	},
	{
		name: 'Sparkline',
		group: 'Drawing',
		program: `root = Col([card])
card = Card([spark], "Weekly visitors")
spark = Svg([area, trend, last], "-4 -4 408 48", "Visitors rising over the week")
area = Polygon("0,40 0,30 57,26 114,28 171,18 229,20 286,10 343,12 400,4 400,40", "chart1", null, null, 0.18)
trend = Polyline("0,30 57,26 114,28 171,18 229,20 286,10 343,12 400,4", null, "chart1", 2)
last = Circle(400, 4, 3, "chart1")`
	},
	{
		name: 'G (move, turn, fade a group)',
		group: 'Drawing',
		program: `root = Col([tags])
tags = Svg([a, b, c, la, lb, lc], "0 0 330 110", "One tag drawn as is, moved and turned, and faded")
a = G([Rect(10, 30, 90, 36, "chart1", null, null, null, 8), SvgText("Tag", 55, 53, 15, "background", "middle", "semibold")])
b = G([Rect(10, 30, 90, 36, "chart1", null, null, null, 8), SvgText("Tag", 55, 53, 15, "background", "middle", "semibold")], "translate(110 0) rotate(-12 55 48)")
c = G([Rect(10, 30, 90, 36, "chart1", null, null, null, 8), SvgText("Tag", 55, 53, 15, "background", "middle", "semibold")], "translate(220 0)", 0.35)
la = SvgText("as drawn", 55, 100, null, "muted", "middle")
lb = SvgText("translate + rotate", 165, 100, null, "muted", "middle")
lc = SvgText("opacity 0.35", 275, 100, null, "muted", "middle")`
	},
	{
		name: 'Circle (legend dots, overlap)',
		group: 'Drawing',
		program: `root = Col([dots])
dots = Svg([d1, t1, d2, t2, d3, t3, web, app, lw, la, lb], "0 0 330 110", "A legend of three dots and two overlapping translucent circles")
d1 = Circle(14, 25, 7, "chart1")
t1 = SvgText("filled", 28, 29, null, "fg")
d2 = Circle(14, 55, 7, null, "chart2", 2.5)
t2 = SvgText("outlined", 28, 59, null, "fg")
d3 = Circle(14, 85, 7, "chart3", null, null, 0.4)
t3 = SvgText("opacity 0.4", 28, 89, null, "fg")
web = Circle(195, 55, 45, "chart1", null, null, 0.5)
app = Circle(255, 55, 45, "chart2", null, null, 0.5)
lw = SvgText("Web", 172, 59, null, "fg", "middle", "medium", false)
la = SvgText("App", 278, 59, null, "fg", "middle", "medium", false)
lb = SvgText("Both", 225, 59, null, "fg", "middle", "semibold", false)`
	},
	{
		name: 'Ellipse (an orbit and a shadow)',
		group: 'Drawing',
		program: `root = Col([ovals])
ovals = Svg([orbit, sun, planet, shadow, ball, l1, l2], "0 0 330 120", "A planet on an elliptical orbit, and a ball with an elliptical shadow")
orbit = Ellipse(110, 52, 95, 32, null, "chart2", 1.5)
sun = Circle(110, 52, 13, "chart3")
planet = Circle(205, 52, 6, "chart1")
shadow = Ellipse(270, 92, 28, 6, "fg", null, null, 0.25)
ball = Circle(270, 55, 26, "chart4")
l1 = SvgText("outlined: an orbit", 110, 112, null, "muted", "middle")
l2 = SvgText("filled, opacity 0.25", 270, 112, null, "muted", "middle")`
	},
	{
		name: 'Rect (square, rounded, outlined)',
		group: 'Drawing',
		note: 'fill, stroke and rx are independent.',
		program: `root = Col([boxes])
boxes = Svg([Rect(10, 10, 40, 40, "chart1"), Rect(75, 10, 50, 40, "chart2", null, null, null, 10), Rect(150, 10, 40, 40, null, "fg", 2, null, 4), c1, c2, c3], "0 0 200 72", "A square, a rounded and an outlined rectangle")
c1 = SvgText("fill", 30, 68, null, "muted", "middle")
c2 = SvgText("rx 10", 100, 68, null, "muted", "middle")
c3 = SvgText("stroke only", 170, 68, null, "muted", "middle")`
	},
	{
		name: 'Line (widths and colours)',
		group: 'Drawing',
		program: `root = Col([lines])
lines = Svg([Line(20, 36, 60, 4, "chart1", 1), Line(90, 36, 130, 4, "chart2", 3), Line(160, 36, 200, 4, "chart4", 6), w1, w3, w6], "0 0 220 54", "Lines of width 1, 3 and 6 in three colours")
w1 = SvgText("width 1", 40, 51, null, "muted", "middle")
w3 = SvgText("width 3", 110, 51, null, "muted", "middle")
w6 = SvgText("width 6", 180, 51, null, "muted", "middle")`
	},
	{
		name: 'Path (closed heart, open curve)',
		group: 'Drawing',
		program: `root = Col([paths])
paths = Svg([heart, wave, l1, l2], "0 0 260 90", "A filled heart and a thick open wave with round ends")
heart = Path("M 50 66 C 22 48 14 30 26 18 C 36 9 48 14 50 24 C 52 14 64 9 74 18 C 86 30 78 48 50 66 Z", "danger")
wave = Path("M 130 50 C 150 10 170 10 185 40 S 220 70 240 30", null, "chart1", 9)
l1 = SvgText("closed with Z, filled", 50, 86, null, "muted", "middle")
l2 = SvgText("open, round line caps", 185, 86, null, "muted", "middle")`
	},
	{
		name: 'Polyline (open, with point markers)',
		group: 'Drawing',
		program: `root = Col([zigzag])
zigzag = Svg([Polyline("10,45 40,15 70,45 100,15 130,45 160,15", null, "chart4", 3), dots, cap], "0 0 170 74", "A zigzag line with a dot on each point")
cap = SvgText("points + circles", 85, 70, null, "muted", "middle")
dots = G([Circle(10, 45, 4, "chart4"), Circle(40, 15, 4, "chart4"), Circle(70, 45, 4, "chart4"), Circle(100, 15, 4, "chart4"), Circle(130, 45, 4, "chart4"), Circle(160, 15, 4, "chart4")])`
	},
	{
		name: 'Polygon (star rating, badge)',
		group: 'Drawing',
		program: `root = Col([rating, badge])
rating = Svg([s1, s2, s3, s4, s5, score], "0 0 330 34", "Rated 4 out of 5")
s1 = Polygon("16,2 19.5,12.1 30.3,12.4 21.7,18.9 24.8,29.1 16,23 7.2,29.1 10.3,18.9 1.7,12.4 12.5,12.1", "warning")
s2 = Polygon("50,2 53.5,12.1 64.3,12.4 55.7,18.9 58.8,29.1 50,23 41.2,29.1 44.3,18.9 35.7,12.4 46.5,12.1", "warning")
s3 = Polygon("84,2 87.5,12.1 98.3,12.4 89.7,18.9 92.8,29.1 84,23 75.2,29.1 78.3,18.9 69.7,12.4 80.5,12.1", "warning")
s4 = Polygon("118,2 121.5,12.1 132.3,12.4 123.7,18.9 126.8,29.1 118,23 109.2,29.1 112.3,18.9 103.7,12.4 114.5,12.1", "warning")
s5 = Polygon("152,2 155.5,12.1 166.3,12.4 157.7,18.9 160.8,29.1 152,23 143.2,29.1 146.3,18.9 137.7,12.4 148.5,12.1", null, "warning", 1.5)
score = SvgText("4.0 · 128 reviews", 180, 21, null, "muted")
badge = Svg([hex, grade, title, sub], "0 0 330 68", "A hexagon badge reading A+")
hex = Polygon("28,4 54,19 54,49 28,64 2,49 2,19", "chart2")
grade = SvgText("A+", 28, 41, 20, "background", "middle", "bold")
title = SvgText("Top grade", 70, 30, null, "fg", "start", "semibold")
sub = SvgText("closed shape from six points", 70, 48, null, "muted")`
	},
	{
		name: 'SvgText (halo on a chart)',
		group: 'Drawing',
		note: 'Text in fg or muted gets a halo in the page colour by default; coloured text gets none unless asked.',
		program: `root = Col([grid])
grid = Grid([Col([halo, Caption("halo: line stops short")]), Col([plain, Caption("halo false: line runs through")])], 2)
halo = Svg([rules, axis, line, SvgText("Peak 42k", 100, 60, 24, "fg", "middle", "bold"), SvgText("Default size", 100, 84, null, "fg", "middle")], "0 0 200 110", "A label on a chart, with a halo")
plain = Svg([rules, axis, line, SvgText("Peak 42k", 100, 60, 24, "fg", "middle", "bold", false), SvgText("Default size", 100, 84, null, "fg", "middle", null, false)], "0 0 200 110", "A label on a chart, without a halo")
rules = G([Line(0, 16, 200, 16, "muted", 0.5), Line(0, 28, 200, 28, "muted", 0.5), Line(0, 40, 200, 40, "muted", 0.5), Line(0, 52, 200, 52, "muted", 0.5), Line(0, 64, 200, 64, "muted", 0.5), Line(0, 76, 200, 76, "muted", 0.5), Line(0, 88, 200, 88, "muted", 0.5)], null, 0.4)
axis = Line(0, 100, 200, 100, "fg", 1.5)
line = Polyline("0,94 30,86 55,72 75,56 100,51 125,54 150,40 175,30 200,14", null, "chart1", 3)`
	},
	{
		name: 'Styled HTML snippet',
		group: 'Media',
		note: 'Uses the app theme through CSS variables (var(--primary), var(--chart-2)…): switch to dark mode to see it follow.',
		program: `root = Col([card])
card = Card([view], "Receipt")
view = HtmlView("<style>table{width:100%}td:last-child{text-align:right}.total td{font-weight:600;color:var(--primary);border:0}.tag{margin-left:8px;background:var(--chart-2);color:var(--primary-foreground);border-radius:999px;padding:1px 8px;font-size:12px}.muted{color:var(--muted-foreground);margin:4px 10px 0;font-size:13px}</style><table><tr><td>Espresso ×2<span class='tag'>Daily</span></td><td>€5.00</td></tr><tr><td>Croissant</td><td>€2.80</td></tr><tr class='total'><td>Total</td><td>€7.80</td></tr></table><p class='muted'>Paid by card · <a href='https://example.com/receipts'>details</a></p>", null, "Café receipt")`
	},
	{
		name: 'HTML at a fixed height',
		group: 'Media',
		note: 'A fixed height of 80 that matches the content (56px swatches inside the 12px frame padding). The script in the source is stripped: HtmlView shows static HTML and CSS only.',
		program: `root = Col([view])
view = HtmlView("<style>.s{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}.s div{height:56px;border-radius:var(--radius);display:flex;align-items:end;padding:6px 8px;box-sizing:border-box;font-size:12px;color:var(--primary-foreground)}</style><div class='s'><div style='background:var(--primary)'>primary</div><div style='background:var(--chart-1)'>chart-1</div><div style='background:var(--chart-2)'>chart-2</div><div style='background:var(--chart-3)'>chart-3</div></div><script>document.body.innerHTML = 'scripts never run'</script>", 80, "Theme colour swatches")`
	},
	{
		name: 'YouTube link',
		group: 'Media',
		note: 'Nothing loads from YouTube until play is clicked.',
		program: `root = Col([video])
video = YouTube("https://www.youtube.com/watch?v=jNQXAC9IVRw", "Me at the zoo")`
	},
	{
		name: 'Image (cover, contain, round)',
		group: 'Media',
		note: 'The picture is wider than its square tiles.',
		program: `root = Col([grid])
pic = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHZpZXdCb3g9JzAgMCAxNjAgOTAnPjxkZWZzPjxsaW5lYXJHcmFkaWVudCBpZD0ncycgeDI9JzAnIHkyPScxJz48c3RvcCBvZmZzZXQ9JzAnIHN0b3AtY29sb3I9JyM2MGE1ZmEnLz48c3RvcCBvZmZzZXQ9JzEnIHN0b3AtY29sb3I9JyNmZGU2OGEnLz48L2xpbmVhckdyYWRpZW50PjwvZGVmcz48cmVjdCB3aWR0aD0nMTYwJyBoZWlnaHQ9JzkwJyBmaWxsPSd1cmwoI3MpJy8+PGNpcmNsZSBjeD0nMTE2JyBjeT0nMzInIHI9JzEyJyBmaWxsPScjZmJiZjI0Jy8+PHBhdGggZD0nTTAgNjQgUTQwIDM4IDgwIDYwIFQxNjAgNTIgVjkwIEgwWicgZmlsbD0nIzRhZGU4MCcvPjxwYXRoIGQ9J00wIDc4IFE1MCA1OCAxMDAgNzYgVDE2MCA3MCBWOTAgSDBaJyBmaWxsPScjMTU4MDNkJy8+PC9zdmc+"
grid = Grid([Col([Image(pic, "Hills at sunset", 1), Caption("cover: fills, crops the sides")]), Col([Image(pic, "Hills at sunset", 1, "lg", "contain"), Caption("contain: whole picture")]), Col([Image(pic, "Hills at sunset", null, "full"), Caption("radius full: a circle")])], 3)`
	},
	{
		name: 'Image from a URL',
		group: 'Media',
		note: 'A remote picture loads only when clicked, and the placeholder names its host.',
		program: `root = Col([photo])
photo = Image("https://upload.wikimedia.org/wikipedia/commons/3/3f/Fronalpstock_big.jpg", "Fronalpstock mountain", 2.4)`
	}
];
