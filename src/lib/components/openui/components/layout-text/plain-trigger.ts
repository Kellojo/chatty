import { isElementNode, type ElementNode } from '@openuidev/lang-core';
import { str } from '../values.js';

/** What may sit inside a Popover's trigger button: inline, non-interactive pieces. */
const INLINE = new Set(['Icon', 'Badge', 'Math']);
/** Containers whose children are lifted into the trigger's single line. */
const CONTAINERS = new Set(['Row', 'Col', 'Box']);

/**
 * A Popover trigger as a flat list of text and inline components. The trigger
 * is a button already, so a control in it (a Button, Link, Input …) would nest
 * one interactive element in another: each shows its label or text instead.
 * Block text (Text, Title, Label …) becomes its plain text.
 */
export function plainTrigger(value: unknown): (string | ElementNode)[] {
	if (Array.isArray(value)) return value.flatMap(plainTrigger);
	if (typeof value === 'string') return value.trim() ? [value] : [];
	if (typeof value === 'number') return [String(value)];
	if (!isElementNode(value)) return [];
	if (INLINE.has(value.typeName)) return [value];
	const props = value.props as Record<string, unknown>;
	if (CONTAINERS.has(value.typeName)) return plainTrigger(props.children);
	const text = str(props.text) ?? str(props.label) ?? str(props.title);
	return text ? [text] : [];
}
