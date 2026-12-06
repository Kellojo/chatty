# Rich text

Use for explanations with formulas, code, quotes or tooltips (Markdown, Math, Code, Quote, Popover). Each program is complete; adapt it, keep the syntax.

## Data explainer

Prompt: “Explain standard deviation with an example.”

```openui
root = Col([Title("Standard deviation", 2), intro, Card([formula, Caption("μ is the mean, N the number of values.")], "The formula"), Card([curve], "Within one σ: about 68% of a normal distribution"), Card([Table(["Value", "Distance from mean", "Squared"], @Each(scores, "x", [x, @Round(x - st.mean, 1), @Round(@Pow(x - st.mean, 2), 1)]))], "Worked example: quiz scores"), Grid([Stat("Mean", @Round(st.mean, 1)), Stat("σ", @Round(st.stdev, 2))], 2), Card([code], "In Python"), Quote("A small σ means the values sit close to the mean; a large one means they are spread out.")])
intro = Markdown("**Standard deviation** (σ) measures how far values typically are from their average.\n\n1. Find the mean.\n2. Square each value's distance from it.\n3. Average those squares and take the square root.")
formula = Math("\\sigma = \\sqrt{\\frac{1}{N} \\sum_{i=1}^{N} (x_i - \\mu)^2}")
scores = [6, 7, 7, 8, 9, 10, 9]
st = @Stats(scores)
curve = Svg([band, Path("M 10 110 C 70 110 90 15 150 15 C 210 15 230 110 290 110", null, "primary", 2.5), Line(150, 15, 150, 110, "muted", 1), Line(10, 110, 290, 110, "border", 1), SvgText("μ", 150, 124, 11, "fg", "middle", "semibold"), SvgText("μ − σ", 100, 124, 10, "muted", "middle"), SvgText("μ + σ", 200, 124, 10, "muted", "middle"), SvgText("68%", 150, 80, 12, "primary", "middle", "semibold")], "0 0 300 130", "Bell curve with the band one standard deviation either side of the mean shaded")
band = Rect(100, 15, 100, 95, "primary", null, null, 0.12)
code = Code("import statistics\n\nscores = [6, 7, 7, 8, 9, 10, 9]\nprint(statistics.pstdev(scores))  # 1.31", "python")
```

## Code

```openui
root = Col([Text("Debounce a function in TypeScript:"), snippet])
snippet = Code("export function debounce<T extends unknown[]>(fn: (...args: T) => void, ms = 200) {\n\tlet timer: ReturnType<typeof setTimeout>;\n\treturn (...args: T) => {\n\t\tclearTimeout(timer);\n\t\ttimer = setTimeout(() => fn(...args), ms);\n\t};\n}", "ts")
```

## Quote

With a cite it is a quotation; without one, a callout.

```openui
root = Col([Label("Quotation"), Quote("Simplicity is prerequisite for reliability.", "Edsger W. Dijkstra"), Label("Callout"), Quote("Remember: the office is closed on Friday for the move.")])
```

## Popover

```openui
root = Col([rate, Text("Ask about the fees before you sign."), Popover("What is APR?", "The annual percentage rate: the yearly cost of a loan including fees.")])
rate = Box([Box([Label("APR"), info], "row", 1), Title("4.9%", 2)], "col", 1, 4, "muted", "lg")
info = Popover([Icon("info", "sm")], [Text("Fixed for 10 years, then variable."), Caption("Source: lender offer, 2 Dec")])
```
