/**
 * Schema helpers shared by every OpenUI component definition
 * (`library.ts` and the group files in `defs/`). Server-free.
 */
import { action, defineComponent, markReactive, tagSchemaId } from '@openuidev/lang-core';
import { z } from 'zod';

export { action };

/** Any component, or plain text. Printed as `Component` in signatures. */
export const child = z.any();
tagSchemaId(child, 'Component');
export const children = z.array(child);

/** A prop the model can bind to a `$variable` for two-way binding. */
export function bindable<T extends z.ZodType>(schema: T): T {
	markReactive(schema);
	return schema;
}

/** A choice: plain text, or a value shown under another label. */
export const option = z.union([z.string(), z.object({ value: z.string(), label: z.string() })]);

export const tone = z.enum(['default', 'muted', 'success', 'warning', 'danger']);
export const gap = z.enum(['sm', 'md', 'lg']);
// Printed as `Tone`/`Gap` in signatures; the prompt lists their values once.
tagSchemaId(tone, 'Tone');
tagSchemaId(gap, 'Gap');

// Components carry no renderer here: the client looks them up by name. The prompt
// prints the description after the signature: keep it to what the signature doesn't say.
export const def = <T extends z.ZodObject>(name: string, description: string, props: T) =>
	defineComponent({ name, description, props, component: null });
