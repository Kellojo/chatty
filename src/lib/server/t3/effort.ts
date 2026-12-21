// Reasoning effort as T3 models it: one of a model's generic options, whose id
// differs per provider (`effort` for Claude, `reasoningEffort` for Codex, …).

import { z } from 'zod';
import type { CodingEffort, CodingModelEffort } from '$lib/coding-environments.js';

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec | null =>
	v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : null;
const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const recs = (v: unknown): Rec[] =>
	Array.isArray(v) ? v.map(rec).filter((r): r is Rec => r !== null) : [];

/** Option ids that mean reasoning effort, by T3's built-in providers. */
const EFFORT_OPTION_IDS = ['effort', 'reasoningEffort', 'reasoning', 'variant', 'thinking'];

export const codingEffortSchema = z.object({
	id: z.string().trim().min(1).max(64),
	value: z.string().trim().min(1).max(64)
});

/** The effort levels a T3 model offers (from its `capabilities`), or null when it has none. */
export function parseModelEffort(capabilities: unknown): CodingModelEffort | null {
	const selects = recs(rec(capabilities)?.optionDescriptors).filter((d) => d.type === 'select');
	const descriptor =
		selects.find((d) => d.role === 'reasoning') ??
		selects.find((d) => EFFORT_OPTION_IDS.includes(String(d.id)));
	const id = str(descriptor?.id);
	if (!descriptor || !id) return null;
	// Values T3's own client applies by editing the prompt (Claude's "ultrathink") aren't levels.
	const injected = Array.isArray(descriptor.promptInjectedValues)
		? descriptor.promptInjectedValues
		: [];
	const options = recs(descriptor.options).filter((o) => str(o.id) && !injected.includes(o.id));
	if (options.length === 0) return null;
	const isLevel = (value: unknown) => options.some((o) => o.id === value);
	return {
		id,
		levels: options.map((o) => ({ value: String(o.id), label: str(o.label) ?? String(o.id) })),
		default: isLevel(descriptor.currentValue)
			? String(descriptor.currentValue)
			: str(options.find((o) => o.isDefault === true)?.id)
	};
}

/** The effort set in a T3 `ModelSelection`, or null when it leaves it to the model. */
export function parseSelectionEffort(selection: unknown): CodingEffort | null {
	const option = recs(rec(selection)?.options).find(
		(o) => EFFORT_OPTION_IDS.includes(String(o.id)) && str(o.value)
	);
	return option ? { id: String(option.id), value: String(option.value) } : null;
}

/** A stored effort column. */
export function parseStoredEffort(raw: string | null): CodingEffort | null {
	if (!raw) return null;
	try {
		return codingEffortSchema.safeParse(JSON.parse(raw)).data ?? null;
	} catch {
		return null;
	}
}

/** The T3 `ModelSelection` for a model at an effort, keeping `otherOptions` (e.g. fast mode). */
export function modelSelection(
	instanceId: string,
	model: string,
	effort: CodingEffort | null,
	otherOptions: unknown = undefined
): { instanceId: string; model: string; options?: unknown[] } {
	const options: unknown[] = recs(otherOptions).filter(
		(o) => !EFFORT_OPTION_IDS.includes(String(o.id)) || typeof o.value !== 'string'
	);
	if (effort) options.push(effort);
	return { instanceId, model, ...(options.length > 0 ? { options } : {}) };
}
