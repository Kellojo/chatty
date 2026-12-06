# Games and practice

Use for quizzes, flashcards, dice, timers and celebrations. Each program is complete; adapt it, keep the syntax.

## Quiz

Prompt: “Quiz me on the chemical symbols of metals.”

```openui
root = Col([Title("Chemical symbols", 2), Caption("Flip the cards to revise, then answer below."), cards, Card([q1, q2, q3], "Questions"), Card([result, again], "Your score"), Celebration(score == 3)])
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
again = Row([Button("Start over", @Reset($q1, $q2, $q3), "outline"), Button("Harder questions", @ToAssistant("Quiz me again with harder chemical symbols"))], "sm")
```

## Dice game

@Random in a Button action draws anew on every click; once the game is over, Play again replaces Roll.

```openui
root = Col([card, Celebration(over)])
$a = 1
$b = 1
$score = 0
over = $score >= 30
face1 = Box([Title("" + $a)], "col", 0, 4, "muted", "lg", true, 64, 64, null, "center", "center")
face2 = Box([Title("" + $b)], "col", 0, 4, "muted", "lg", true, 64, 64, null, "center", "center")
card = Card([Row([face1, face2], "md", "center"), Stat("Score", $score, over ? "done!" : "goal: 30"), over ? again : roll], "Roll to 30")
roll = Button("Roll", Action([@Set($a, @Random(1, 6, true)), @Set($b, @Random(1, 6, true)), @Set($score, $score + $a + $b)]))
again = Button("Play again", @Reset($a, $b, $score), "outline")
```

## Flashcard

```openui
root = Col([Title("Spanish: food", 3), Grid([a, b, c], 3)])
a = Flashcard("la manzana", "the apple")
b = Flashcard("el pan", "the bread", "Think breakfast")
c = Flashcard("el queso", [Text("the cheese"), Caption("queso manchego: from La Mancha")])
```

## Timer (short)

Buttons set the time; the Timer counts down from it.

```openui
root = Col([Timer($plank, "Plank"), Col([Caption("Set time"), Row([Button("30 s", @Set($plank, 30), "outline"), Button("1 min", @Set($plank, 60), "outline")], "sm")], "sm")])
$plank = 45
```
