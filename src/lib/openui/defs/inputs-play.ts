/**
 * Inputs and play components: more ways to ask the user something, and small
 * interactive pieces (timers, flashcards, a confetti burst). Schemas only;
 * the client renders them from `components/openui/components/inputs-play/`.
 *
 * Prop names and order follow `@openuidev/intelligent-ui-library` where the
 * app supports them, so programs written for it mostly work here too.
 */
import type { DefinedComponent } from '@openuidev/lang-core';
import { z } from 'zod';
import { action, bindable, children, def, option } from '../schema.js';

const choice = z.union([
	z.string(),
	z.object({ value: z.string(), label: z.string(), description: z.string().optional() })
]);
/** A face of a card: plain text, or components. */
const slot = z.union([z.string(), children]);

// ── Inputs ──────────────────────────────────────────────────────────────────

const IconButton = def(
	'IconButton',
	'round; icon: a lucide name',
	z.object({
		icon: z.string(),
		action: action().optional(),
		label: z.string().optional(),
		variant: z.enum(['outline', 'ghost', 'solid']).optional()
	})
);
const Pressable = def(
	'Pressable',
	'makes a tile clickable; needs an action',
	z.object({ children, action: action().optional(), selected: z.boolean().optional() })
);
const TextArea = def(
	'TextArea',
	'rows 2-20',
	z.object({
		value: bindable(z.string()),
		label: z.string().optional(),
		placeholder: z.string().optional(),
		rows: z.number().optional()
	})
);
const SegmentedControl = def(
	'SegmentedControl',
	'2-4 short choices',
	z.object({
		value: bindable(z.string()),
		options: z.array(option),
		block: z.boolean().optional(),
		label: z.string().optional()
	})
);
const RadioGroup = def(
	'RadioGroup',
	'cards: choices with a description',
	z.object({
		value: bindable(z.string()),
		options: z.array(choice),
		label: z.string().optional(),
		variant: z.enum(['list', 'pills', 'cards']).optional()
	})
);
const DatePicker = def(
	'DatePicker',
	'value, min, max: "YYYY-MM-DD"',
	z.object({
		value: bindable(z.string()),
		label: z.string().optional(),
		min: z.string().optional(),
		max: z.string().optional()
	})
);
const Form = def(
	'Form',
	'groups fields; action: its submit button (Enter submits)',
	z.object({ children, action: action().optional(), submitLabel: z.string().optional() })
);

// ── Play ────────────────────────────────────────────────────────────────────

const Timer = def(
	'Timer',
	'countdown with own Start/Pause/Reset; Buttons only set the seconds',
	z.object({ seconds: bindable(z.number()), label: z.string().optional() })
);
const Flashcard = def(
	'Flashcard',
	'flips when tapped',
	z.object({ front: slot, back: slot, hint: z.string().optional() })
);
const Celebration = def(
	'Celebration',
	'confetti when when turns true, e.g. Celebration($score == 5)',
	z.object({ when: z.boolean() })
);

export const inputsPlayComponents: DefinedComponent[] = [
	IconButton,
	Pressable,
	TextArea,
	SegmentedControl,
	RadioGroup,
	DatePicker,
	Form,
	Timer,
	Flashcard,
	Celebration
];

export const inputsPlayGroups = [
	{
		name: 'Inputs',
		components: [
			'IconButton',
			'Pressable',
			'TextArea',
			'SegmentedControl',
			'RadioGroup',
			'DatePicker',
			'Form'
		]
	},
	{ name: 'Play', components: ['Timer', 'Flashcard', 'Celebration'] }
];
