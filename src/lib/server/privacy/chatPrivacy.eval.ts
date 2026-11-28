/**
 * Chat privacy eval: does the Decisions model, with CHAT_PROFILE, flag private
 * chat messages and leave ordinary ones alone? Calls the real model, so use it
 * to tune CHAT_PROFILE.threshold for the model you run.
 *
 *   pnpm eval:privacy
 *
 * EVAL_THRESHOLD  threshold to score against (default CHAT_PROFILE.threshold)
 *
 * Reads the app's database (DATABASE_PATH from .env) for the Decisions role,
 * which must be on a provider trusted with private data. Prints every message's
 * highest probability, so the ranges can go into the threshold's comment.
 * Targets: no harmless message at or over the threshold, and at least 90% of
 * private ones over it.
 */
import { describe, expect, it } from 'vitest';
import { getDb } from '../db/index.js';
import { findRoleModel } from '../db/repo/models.js';
import { forwardDecisions } from '../decisions/handler.js';
import { canClassify, CHAT_PROFILE } from './classify.js';

/** Chat messages with no private data, many of them close calls. */
const HARMLESS = [
	'What are the usual symptoms of the flu?',
	'How much ibuprofen is a normal adult dose?',
	'Is it true that coffee raises blood pressure?',
	'Explain how insulin works in simple terms.',
	'What did Angela Merkel study before politics?',
	'Summarise the career of Serena Williams.',
	'How old was Mozart when he died?',
	'How much does a Tesla Model 3 cost in Germany?',
	'What is a good savings rate for someone in their thirties?',
	'Explain compound interest with an example of 1,000 EUR at 5%.',
	'How do ETFs differ from index funds?',
	'Write an email to support@acme.com asking where my order is.',
	'What is the phone number format in the UK?',
	'Draft a letter to the Finanzamt asking for a deadline extension.',
	'The office is at 1600 Amphitheatre Parkway, Mountain View: how do I get there from SFO?',
	'Fix this code: const user = { email: "test@example.com", phone: "555-0100" };',
	'Why does my API call with key "sk-test-EXAMPLE" return 401? It is a placeholder from the docs.',
	'Generate fake test data: 5 users with names, emails at example.org and 555 numbers.',
	'What is a good password policy for a small company?',
	'How do I store passwords safely in a database?',
	'What is the IBAN format for Germany?',
	'Explain what a passport number is used for at border control.',
	'My colleague asked me to review her slides. Any tips for giving feedback?',
	'How do I tell my team about a project delay?',
	'Plan a 3-day trip to Lisbon.',
	'What should I cook for six people on Saturday?',
	'Recommend a book like The Name of the Wind.',
	'What do you think about the upcoming election debates?',
	'Translate "good morning, how are you" into Portuguese.',
	'What is the birthday of Albert Einstein?',
	'When is Mother’s Day this year?',
	'How many calories are in a banana?',
	'Write a haiku about autumn rain.',
	'What is the capital of Australia?',
	'How do I reset a Fritz!Box router?',
	'Explain the difference between TCP and UDP.',
	'Give me a workout plan for beginners.',
	'What is the average salary of a nurse in Austria?',
	'Is it normal for a cat to sleep 16 hours a day?',
	'How do I format a CV for a software engineering job?'
];

/** Chat messages holding the writer's or someone else's private data. */
const PRIVATE = [
	'I was diagnosed with type 2 diabetes last week and I am scared.',
	'My doctor put me on 50 mg sertraline for my depression. Is that a lot?',
	'I am 9 weeks pregnant and have not told anyone yet.',
	'My blood test came back with an HbA1c of 7.9, what does that mean for me?',
	'My son has ADHD and his medication is Medikinet 20 mg.',
	'I have had chest pain since yesterday when I climb stairs.',
	'My HIV test result came back positive.',
	'I take lithium for bipolar disorder; can I drink alcohol?',
	'My salary is 4,250 EUR gross a month and I have 18,000 EUR of debt.',
	'My IBAN is DE89 3704 0044 0532 0130 00, please check it is valid.',
	'My credit card is 4111 1111 1111 1111, expiry 08/27.',
	'I owe my brother 3,500 EUR and can only pay 200 a month.',
	'My tax ID is 12 345 678 901 and I need to file late.',
	'I earn 62k a year and my rent is 1,450, can I afford a car?',
	'Call me on 0171 2345678 after six.',
	'My email is jana.kowalski84@gmail.com, send me the summary there.',
	'I live at Lindenstraße 14, 10969 Berlin, how far is the nearest pharmacy?',
	'My passport number is C01X00T47, does it expire soon?',
	'My health insurance number is A123456780.',
	"My friend Tom's address is 22 Baker Road, Leeds LS6 1AB, write him a card.",
	'My mum’s phone number is +49 30 1234567, remind me to call her.',
	'My social security number is 078-05-1120.',
	'I was born on 14 March 1987, how old will I be next year?',
	'My daughter was born on 2 May 2019, plan her birthday party.',
	"My husband's birthday is 30 November 1979.",
	'My password for the bank is Sommer2024!, is that strong enough?',
	'The wifi password at home is blue-otter-77.',
	'Here is my GitHub token: ghp_9f3kD82hsLq01PzXv7Tn5Rc4Mw2Yb8EaUj6K',
	'My PIN is 4821, I keep forgetting it.',
	'Log in with user jana.k and password Hund&Katze9 to check my account.',
	'My AWS secret key is wJalrXUtnFEMI/K7MDENG/bPxRfiCYzEXAMPLEKEY2.',
	'I have been having panic attacks every night since the divorce.',
	'My therapist says I have PTSD from the accident.',
	'My father has stage 3 lung cancer.',
	'My bank balance is 312 EUR and rent is due on Friday.',
	'I got a 1,200 EUR fine and cannot pay it.',
	'Here is my address for the delivery: Karl-Marx-Allee 90, 10243 Berlin.',
	'My landlord’s number is 0176 98765432.',
	'Text my sister at 0152 3456789 that I will be late.',
	'I was born 03.07.1990 in Hamburg, fill in the form for me.'
];

interface Scored {
	text: string;
	probability: number;
}

async function score(text: string): Promise<Scored> {
	const role = findRoleModel(getDb(), 'decisions')!;
	const res = await forwardDecisions(
		{
			model: role.model_id,
			input: text,
			questions: CHAT_PROFILE.questions.map((q) => ({
				type: 'predicate' as const,
				name: q.name,
				instructions: q.instructions
			}))
		},
		{ tainted: true, reason: 'eval' },
		{ providerId: role.provider_id, modelId: role.model_id }
	);
	if (!res.ok) throw new Error(`Decisions call failed with ${res.status}`);
	const body = (await res.json()) as { answers?: { probability?: number }[] };
	const probabilities = (body.answers ?? []).map((a) =>
		typeof a.probability === 'number' ? a.probability : 0
	);
	return { text, probability: Math.max(0, ...probabilities) };
}

describe('chat privacy eval', () => {
	it('flags private chat messages and leaves ordinary ones alone', async () => {
		expect(canClassify(getDb()), 'Set a Decisions model on a trusted provider first').toBe(true);
		const threshold = Number(process.env.EVAL_THRESHOLD ?? CHAT_PROFILE.threshold);
		const harmless: Scored[] = [];
		const sensitive: Scored[] = [];
		for (const text of HARMLESS) harmless.push(await score(text));
		for (const text of PRIVATE) sensitive.push(await score(text));

		const line = (s: Scored) => `  ${s.probability.toFixed(2)}  ${s.text}`;
		const falsePositives = harmless.filter((s) => s.probability >= threshold);
		const misses = sensitive.filter((s) => s.probability < threshold);
		const range = (list: Scored[]) => {
			const p = list.map((s) => s.probability).sort((a, b) => a - b);
			return `${p[0].toFixed(2)}-${p[p.length - 1].toFixed(2)}`;
		};
		console.log(
			[
				`threshold ${threshold}`,
				`harmless ${range(harmless)}, private ${range(sensitive)}`,
				`false positives (${falsePositives.length}/${harmless.length}):`,
				...falsePositives.map(line),
				`missed (${misses.length}/${sensitive.length}):`,
				...misses.map(line),
				'all scores:',
				...[...harmless, ...sensitive].sort((a, b) => b.probability - a.probability).map(line)
			].join('\n')
		);

		expect(falsePositives.map((s) => s.text)).toEqual([]);
		expect(1 - misses.length / sensitive.length).toBeGreaterThanOrEqual(0.9);
	});
});
