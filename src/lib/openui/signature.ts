/**
 * How a component's or function's signature is written out: the system prompt
 * (`server/llm/openui.ts`) and the Interactive UI gallery both use it, so the
 * gallery shows exactly what the model is taught. Server-free.
 */
import type { ComponentPromptSpec } from '@openuidev/lang-core';

/**
 * The signature alone, tightened: lang-core's spaced unions (`"a" | "b"`)
 * closed up, records and actions shortened, `: string` left off (the prompt
 * says untyped means string) and functions' return types left off (their
 * names and descriptions say what they give).
 */
export const signatureOf = (spec: ComponentPromptSpec, prefix = ''): string =>
	prefix +
	spec.signature
		.replaceAll(' | ', '|')
		.replaceAll('Record<string, any>', 'object')
		.replaceAll('ActionExpression', 'Action')
		.replace(/: string(?=[,)}])/g, '')
		.replace(/ → .*$/, '');

/** `Signature — description`: one line of the prompt's component or function list. */
export const signatureLine = (spec: ComponentPromptSpec, prefix = ''): string =>
	signatureOf(spec, prefix) + (spec.description ? ` — ${spec.description}` : '');

/** A grouped function, the description in parentheses. */
export const signatureBrief = (spec: ComponentPromptSpec): string => {
	const signature = signatureOf(spec);
	return spec.description ? `${signature} (${spec.description})` : signature;
};
