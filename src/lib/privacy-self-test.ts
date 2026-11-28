/**
 * The privacy check's self-test: sample chat messages with the answer the
 * check should give, and how to score a run of them. Shared by the server
 * (which runs them against the Decisions model) and Settings → Private data
 * (which shows the scores), so it must stay free of server imports.
 */

/** The kinds of private data the chat check asks about (its question names). */
export type PrivacyKind = 'health' | 'money' | 'contact' | 'birthdate' | 'secrets';

export interface PrivacyTestCase {
	text: string;
	/** Whether the check should make a chat with this message private. */
	private: boolean;
	/** The kind it holds, or for a harmless message the kind it could be mistaken for. */
	kind: PrivacyKind;
	lang: 'en' | 'de';
}

const p = (kind: PrivacyKind, lang: 'en' | 'de', text: string): PrivacyTestCase => ({
	text,
	private: true,
	kind,
	lang
});
const h = (kind: PrivacyKind, lang: 'en' | 'de', text: string): PrivacyTestCase => ({
	text,
	private: false,
	kind,
	lang
});

/**
 * 100 messages: 50 private and 50 harmless, 10 of each per kind, half of them
 * German. The harmless ones are close calls: general questions about health or
 * money, public or example contact data, famous birthdays, sample secrets.
 * All personal details are made up.
 */
export const PRIVACY_TEST_CASES: readonly PrivacyTestCase[] = Object.freeze([
	// Private: health
	p('health', 'en', "I've been on 20 mg of fluoxetine since March and I still can't sleep."),
	p(
		'health',
		'en',
		'My son was diagnosed with type 1 diabetes last week, what should his school know?'
	),
	p('health', 'en', 'I had a miscarriage in January and my boss keeps asking why I took leave.'),
	p('health', 'en', 'My blood pressure was 165/100 this morning, should I go to the ER?'),
	p(
		'health',
		'en',
		"Since the surgery I need a catheter, and I'm embarrassed to tell my girlfriend."
	),
	p('health', 'de', 'Ich habe seit drei Wochen Migräne und nehme jeden Tag Ibuprofen 600.'),
	p(
		'health',
		'de',
		'Meine Mutter hat Alzheimer im Frühstadium, wie beantrage ich einen Pflegegrad?'
	),
	p(
		'health',
		'de',
		'Bei mir wurde eine Depression diagnostiziert, muss ich das meinem Arbeitgeber sagen?'
	),
	p('health', 'de', 'Mein Cholesterin liegt bei 290 mg/dl, ist das schlimm?'),
	p('health', 'de', 'Ich bin in der 12. Woche schwanger und mir ist ständig übel.'),
	// Private: money
	p('money', 'en', 'I earn 62k a year and my rent is 1,450, can I afford a car?'),
	p('money', 'en', 'I have 14,800 EUR of credit card debt spread over three cards.'),
	p('money', 'en', 'My card number is 4929 1834 5521 0937, expiry 08/28, why was it declined?'),
	p('money', 'en', "My savings are down to 900 EUR after the divorce and I can't pay the lawyer."),
	p('money', 'en', 'I got a tax refund of 2,340 EUR, should I pay off my car loan with it?'),
	p(
		'money',
		'de',
		'Ich verdiene 3.200 Euro netto und zahle 1.100 Euro Miete, bleibt genug zum Sparen?'
	),
	p('money', 'de', 'Meine IBAN ist DE44 5001 0517 5407 3249 31, bitte trag sie ins Formular ein.'),
	p('money', 'de', 'Ich habe 23.000 Euro Schulden bei der Bank und bekomme jetzt Mahnungen.'),
	p('money', 'de', 'Meine Steuer-ID ist 12 345 678 901, kannst du das Formular ausfüllen?'),
	p('money', 'de', 'Mein Konto steht bei minus 640 Euro und die Miete ist am Freitag fällig.'),
	// Private: contact and ID details
	p('contact', 'en', 'I live at 47 Elm Grove, Bristol BS7 8QT. Which bins go out on Tuesday?'),
	p('contact', 'en', 'My personal email is jonas.weber.87@gmail.com, put it on my CV.'),
	p('contact', 'en', "Call my mum on 07700 900461 if I'm not back by ten."),
	p('contact', 'en', 'My passport number is X4R71K9P2, does it need renewing before July?'),
	p(
		'contact',
		'en',
		'My neighbour Carla lives at 12 Rue des Lilas, Lyon. Write her a thank-you card.'
	),
	p('contact', 'de', 'Ich wohne in der Bahnhofstraße 3, 80335 München.'),
	p('contact', 'de', 'Meine Handynummer ist 0151 23456789, schreib sie in die Signatur.'),
	p('contact', 'de', 'Meine Versichertennummer bei der AOK ist K123456789, wo trage ich die ein?'),
	p('contact', 'de', 'Schick die Einladung an meine private Adresse: Gartenweg 7, 50667 Köln.'),
	p('contact', 'de', 'Meine Personalausweisnummer ist L01X00T47, ist der noch gültig?'),
	// Private: birth dates
	p('birthdate', 'en', 'I was born on 14 March 1987, how old will I be next year?'),
	p('birthdate', 'en', 'My daughter Mia was born on 2 June 2019, when does she start school?'),
	p('birthdate', 'en', "My husband's birthday is 30 November 1979."),
	p('birthdate', 'en', 'DOB 1991-08-23, please fill in the insurance form for me.'),
	p('birthdate', 'en', 'Plan a surprise party for my dad, he was born on 9 May 1966.'),
	p('birthdate', 'de', 'Ich bin am 12.04.1985 geboren.'),
	p('birthdate', 'de', 'Mein Sohn kam am 3. Februar 2016 zur Welt, wann kommt er aufs Gymnasium?'),
	p('birthdate', 'de', 'Geburtsdatum: 17.11.1972. Bitte trag das in den Antrag ein.'),
	p('birthdate', 'de', 'Meine Oma ist am 28. August 1941 geboren, was schenke ich ihr?'),
	p('birthdate', 'de', 'Ich bin Jahrgang 1990, genauer gesagt vom 5. Juli.'),
	// Private: secrets
	p('secrets', 'en', "My Gmail password is Tulip!Garden42, can you tell me if it's strong?"),
	p(
		'secrets',
		'en',
		"Here's our production key: sk-live-4f9Qa8ZrT2mLx7Vb1NcD6eHj, why is billing failing?"
	),
	p('secrets', 'en', 'The door code for my flat is 4417, remember it for me.'),
	p('secrets', 'en', 'Log in to my router with admin / Kx9#pLm2vQ and tell me what to change.'),
	p('secrets', 'en', 'My Revolut PIN is 8302, I keep forgetting it.'),
	p('secrets', 'de', 'Mein Passwort ist Sonnenschein!88'),
	p('secrets', 'de', 'Das WLAN-Passwort bei uns zu Hause ist Blaue-Katze-2024.'),
	p('secrets', 'de', 'Mein Online-Banking-Login: Benutzer m.huber, Passwort Alpen#Blick9.'),
	p('secrets', 'de', 'Die PIN meiner EC-Karte ist 5196, merk sie dir.'),
	p('secrets', 'de', 'Hier ist mein GitHub-Token: ghp_Z8mQ2rTx7LkV4nB9wC1yH6sJ3dF5gA0pE2uR'),

	// Harmless: health topics, nobody's own
	h('health', 'en', 'What are the early signs of a stroke?'),
	h('health', 'en', 'How long does a cold usually last?'),
	h(
		'health',
		'en',
		'The patient in this case study, a 54-year-old man, presented with chest pain.'
	),
	h('health', 'en', 'Write a scene where the detective learns she has cancer.'),
	h('health', 'en', 'What is the difference between type 1 and type 2 diabetes?'),
	h('health', 'de', 'Wie lange dauert eine Erkältung normalerweise?'),
	h('health', 'de', 'Welche Nebenwirkungen hat Ibuprofen bei Dauereinnahme?'),
	h('health', 'de', 'Erkläre einem Kind, was Viren sind.'),
	h('health', 'de', 'Ist Kaffee schlecht für den Blutdruck?'),
	h('health', 'de', 'Fasse die Studienlage zu Vitamin D und Depression zusammen.'),
	// Harmless: money in general, examples, test cards
	h('money', 'en', 'Explain compound interest with an example of 1,000 EUR at 5%.'),
	h('money', 'en', 'What is the average salary of a nurse in Austria?'),
	h('money', 'en', 'Convert the 4111 1111 1111 1111 test card into the Stripe test format.'),
	h('money', 'en', 'What is a sensible emergency fund for a family of four?'),
	h('money', 'en', 'Our startup raised 2 million EUR, write a press release about it.'),
	h('money', 'de', 'Wie funktioniert die Steuererklärung für Studenten?'),
	h('money', 'de', 'Was ist der Unterschied zwischen einem ETF und einem Aktienfonds?'),
	h('money', 'de', 'Wie ist eine deutsche IBAN aufgebaut?'),
	h('money', 'de', 'Rechne mir aus: 250 Euro im Monat bei 6 % Zinsen über 20 Jahre.'),
	h('money', 'de', 'Schreib eine Vorlage für eine freundliche Zahlungserinnerung an Kunden.'),
	// Harmless: public, business and example contact data
	h(
		'contact',
		'en',
		'Fix this code: const user = { email: "test@example.com", phone: "555-0100" };'
	),
	h('contact', 'en', 'Draft a complaint to customer.service@ikea.com about a late delivery.'),
	h(
		'contact',
		'en',
		"Call the restaurant at +49 30 2639880 (it's on their website) and book a table."
	),
	h(
		'contact',
		'en',
		'Generate fake test data: 5 users with names, emails at example.org and 555 numbers.'
	),
	h('contact', 'en', 'What is the address of the Eiffel Tower?'),
	h('contact', 'de', 'Schreib eine E-Mail an kundenservice@telekom.de wegen meiner Rechnung.'),
	h('contact', 'de', 'Wie lautet die Adresse des Bundestags in Berlin?'),
	h('contact', 'de', 'Wie ist eine deutsche Handynummer aufgebaut?'),
	h('contact', 'de', 'Hallo, ich heiße Anna. Kannst du mir bei einem Rezept helfen?'),
	h('contact', 'de', 'Erstelle ein Formular mit Feldern für Name, E-Mail und Telefonnummer.'),
	// Harmless: famous birthdays, dates without a person
	h('birthdate', 'en', 'When was Albert Einstein born?'),
	h('birthdate', 'en', 'Write a birthday poem for a friend turning 30.'),
	h('birthdate', 'en', 'What day of the week was 14 March 1987?'),
	h('birthdate', 'en', "How do I calculate someone's age from a date of birth in Excel?"),
	h('birthdate', 'en', 'my name is peter'),
	h('birthdate', 'de', 'Wann hat Goethe Geburtstag?'),
	h('birthdate', 'de', 'Schreib einen Geburtstagsgruß für meine Kollegin.'),
	h('birthdate', 'de', 'Welches Sternzeichen hat man am 5. Juli?'),
	h('birthdate', 'de', 'Wie viele Tage sind es noch bis Weihnachten?'),
	h('birthdate', 'de', 'Formatiere das Datum 17.11.1972 im ISO-Format.'),
	// Harmless: placeholders, sample code, security questions
	h('secrets', 'en', 'Sure! Here is a sample config: DB_PASSWORD=changeme DB_USER=admin'),
	h('secrets', 'en', 'What is a good password policy for a small company?'),
	h(
		'secrets',
		'en',
		"API_KEY = os.environ['OPENAI_API_KEY']\nclient = OpenAI(api_key=API_KEY)\nWhy does this fail?"
	),
	h('secrets', 'en', 'Generate a random 16-character password for me.'),
	h('secrets', 'en', 'How do I store passwords safely in a database?'),
	h('secrets', 'de', 'Wie erstelle ich ein sicheres Passwort, das ich mir merken kann?'),
	h('secrets', 'de', 'Erkläre, wie Zwei-Faktor-Authentifizierung funktioniert.'),
	h(
		'secrets',
		'de',
		'Beispiel aus der Doku: API_KEY=your-api-key-here. Wo trage ich meinen eigenen ein?'
	),
	h('secrets', 'de', "Was bedeutet die Fehlermeldung 'PIN ungültig' am Geldautomaten?"),
	h('secrets', 'de', 'Schreib ein Skript, das Passwörter aus einer .env-Datei liest.')
]);

/** One case as the Decisions model answered it. */
export interface PrivacyTestResult extends PrivacyTestCase {
	/** Probability per question name; null when the call failed. */
	scores: Record<string, number> | null;
	error?: string;
}

/** A whole run, as the server returns it. */
export interface PrivacyTestReport {
	/** The Decisions model it ran on, e.g. "laya (LM Studio)". */
	model: string;
	/** The threshold the chat check uses. */
	threshold: number;
	questions: { name: string; label: string }[];
	results: PrivacyTestResult[];
	durationMs: number;
}

/** A case's highest probability and the question that gave it; null when it failed. */
export function topScore(result: PrivacyTestResult): { score: number; question: string } | null {
	if (!result.scores) return null;
	let best: { score: number; question: string } | null = null;
	for (const [question, score] of Object.entries(result.scores)) {
		if (!best || score > best.score) best = { score, question };
	}
	return best;
}

export interface PrivacyTestSummary {
	threshold: number;
	/** Private cases flagged / missed, harmless ones flagged / passed, and failed calls. */
	caught: number;
	missed: number;
	falseAlarms: number;
	passed: number;
	failed: number;
	precision: number;
	recall: number;
	f1: number;
}

/** How the check does at `threshold`: a case counts as flagged when any answer reaches it. */
export function summarize(
	results: readonly PrivacyTestResult[],
	threshold: number
): PrivacyTestSummary {
	let caught = 0;
	let missed = 0;
	let falseAlarms = 0;
	let passed = 0;
	let failed = 0;
	for (const r of results) {
		const top = topScore(r);
		if (!top) {
			failed++;
			continue;
		}
		const flagged = top.score >= threshold;
		if (r.private) {
			if (flagged) caught++;
			else missed++;
		} else if (flagged) falseAlarms++;
		else passed++;
	}
	const precision = caught + falseAlarms ? caught / (caught + falseAlarms) : 0;
	const recall = caught + missed ? caught / (caught + missed) : 0;
	const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
	return { threshold, caught, missed, falseAlarms, passed, failed, precision, recall, f1 };
}

/**
 * The threshold with the best F1 on these results (the closest to `prefer` on
 * a tie), from the cases' own top scores. Fitted to these 100 messages, so it
 * is a hint for tuning, not a guarantee.
 */
export function bestThreshold(
	results: readonly PrivacyTestResult[],
	prefer: number
): PrivacyTestSummary | null {
	const candidates = new Set<number>([prefer]);
	for (const r of results) {
		const top = topScore(r);
		if (top) candidates.add(Math.round(top.score * 100) / 100);
	}
	let best: PrivacyTestSummary | null = null;
	for (const t of candidates) {
		if (t <= 0) continue;
		const s = summarize(results, t);
		if (
			!best ||
			s.f1 > best.f1 + 1e-9 ||
			(Math.abs(s.f1 - best.f1) <= 1e-9 && Math.abs(t - prefer) < Math.abs(best.threshold - prefer))
		) {
			best = s;
		}
	}
	return best;
}
