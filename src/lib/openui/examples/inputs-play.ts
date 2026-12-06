/**
 * Example programs for the inputs and play components (`defs/inputs-play.ts`),
 * for the review gallery. `inputs-play.spec.ts` parses and evaluates each one.
 */
export const inputsPlayExamples: { name: string; group: string; program: string; note?: string }[] =
	[
		{
			name: 'IconButton',
			group: 'Inputs',
			program: `root = Col([card])
$likes = 0
card = Card([Text("Liked " + $likes + " times"), Row([Row([like, unlike, clear], "sm"), Row([Caption("Next song"), skip], "sm")], "md", "between")], "Song of the day", "Bonobo — Kerala")
clear = IconButton("x", @Reset($likes), "Clear likes", "ghost")
like = IconButton("thumbs-up", @Set($likes, $likes + 1), "Like")
unlike = IconButton("thumbs-down", @Set($likes, $likes - 1), "Dislike")
skip = IconButton("chevron-right", @ToAssistant("Suggest another song"), "Next song", "solid")`
		},
		{
			name: 'Pressable',
			group: 'Inputs',
			program: `root = Col([Title("Pick a plan", 3), Grid([basic, pro, team], 3), Caption("Selected: " + $plan)])
$plan = "Pro"
basic = Pressable([Text("Basic"), Stat("Per month", "€4")], @Set($plan, "Basic"), $plan == "Basic")
pro = Pressable([Text("Pro"), Stat("Per month", "€9")], @Set($plan, "Pro"), $plan == "Pro")
team = Pressable([Text("Team"), Stat("Per month", "€19")], @Set($plan, "Team"), $plan == "Team")`,
			note: 'Tiles that set a $variable; selected marks the current one.'
		},
		{
			name: 'TextArea',
			group: 'Inputs',
			program: `root = Col([card])
$notes = ""
card = Card([notes, Caption($notes == "" ? "Nothing written yet" : "Ready to send"), send], "Feedback")
notes = TextArea($notes, "What could be better?", "Write a few lines…", 4)
send = Button("Send feedback", @ToAssistant("Here is my feedback: " + $notes))`
		},
		{
			name: 'SegmentedControl',
			group: 'Inputs',
			program: `root = Col([range, Text("Showing the " + $range + " view"), units])
$range = "week"
$units = "metric"
range = SegmentedControl($range, [{value: "day", label: "Day"}, {value: "week", label: "Week"}, {value: "month", label: "Month"}], true, "Range")
units = SegmentedControl($units, ["metric", "imperial"])`
		},
		{
			name: 'RadioGroup',
			group: 'Inputs',
			program: `root = Col([size, delivery, Text("You chose a " + $size + " pizza, " + $delivery + ".")])
$size = "medium"
$delivery = "pickup"
size = RadioGroup($size, ["small", "medium", "large"], "Size", "pills")
delivery = RadioGroup($delivery, [{value: "pickup", label: "Pick up", description: "Ready in 15 minutes"}, {value: "delivery", label: "Delivery", description: "About 40 minutes, €3"}], "How", "cards")`
		},
		{
			name: 'RadioGroup (list)',
			group: 'Inputs',
			program: `root = Col([q, Button("Check", @ToAssistant("My answer: " + $answer))])
$answer = "Venus"
q = RadioGroup($answer, ["Mercury", "Venus", "Mars"], "Which planet is closest to the sun?")`
		},
		{
			name: 'DatePicker',
			group: 'Inputs',
			program: `root = Col([card])
$checkin = "2026-12-18"
$checkout = "2026-12-21"
card = Card([Grid([from, to], 2), Caption(@FormatDate($checkin, "short") + " – " + @FormatDate($checkout, "short") + " · " + @Plural(@DaysBetween($checkin, $checkout), "night"))], "Your stay")
from = DatePicker($checkin, "Check-in", "2026-12-05", "2027-06-30")
to = DatePicker($checkout, "Check-out", $checkin)`
		},
		{
			name: 'Form',
			group: 'Inputs',
			program: `root = Col([Card([form], "Book a table", "Tonight or later this week")])
$name = ""
$guests = 2
$date = ""
$diet = "none"
$notes = ""
form = Form([Input($name, "Your name", "Name"), Slider($guests, 1, 8, 1, "Guests"), DatePicker($date, "Date"), RadioGroup($diet, ["none", "vegetarian", "vegan"], "Diet", "pills"), TextArea($notes, "Anything else?", "Allergies, seating…")], @ToAssistant("Book a table for " + $name + ": " + $guests + " guests on " + $date + ", diet: " + $diet + ". " + $notes), "Book table")`,
			note: 'In a Card the Form fills it. Enter in the name field submits too.'
		},
		{
			name: 'Timer',
			group: 'Play',
			program: `root = Col([timer, done])
$left = 300
timer = Timer($left, "Tea steeping")
done = Text($left == 0 ? "Your tea is ready." : "Steep for 5 minutes.", $left == 0 ? "success" : "muted")`
		},
		{
			name: 'Timer (short)',
			group: 'Play',
			program: `root = Col([Timer($plank, "Plank"), Col([Caption("Set time"), Row([Button("30 s", @Set($plank, 30), "outline"), Button("1 min", @Set($plank, 60), "outline")], "sm")], "sm")])
$plank = 45`,
			note: 'Buttons set the time; the Timer counts down from it.'
		},
		{
			name: 'Flashcard',
			group: 'Play',
			program: `root = Col([Title("Spanish: food", 3), Grid([a, b, c], 3)])
a = Flashcard("la manzana", "the apple")
b = Flashcard("el pan", "the bread", "Think breakfast")
c = Flashcard("el queso", [Text("the cheese"), Caption("queso manchego: from La Mancha")])`
		},
		{
			name: 'Celebration',
			group: 'Play',
			program: `root = Col([Card([q, feedback], "Quick quiz"), Celebration($answer == "Paris")])
$answer = "Paris"
q = RadioGroup($answer, ["Lyon", "Paris", "Marseille"], "What is the capital of France?", "pills")
feedback = Text($answer == "" ? "Pick one." : $answer == "Paris" ? "Correct!" : "Not quite, try again.", $answer == "Paris" ? "success" : "muted")`,
			note: 'Confetti once the right answer is picked (not with reduced motion).'
		},
		{
			name: 'Celebration (button)',
			group: 'Play',
			program: `root = Col([Card([Text("All 12 tasks done this week."), Button("Celebrate", @Set($party, true))], "Weekly review"), Celebration($party)])
$party = false`
		}
	];
