/** A choice as SegmentedControl and RadioGroup show it. */
export interface Choice {
	value: string;
	label: string;
	description?: string;
}

const text = (v: unknown): string | undefined =>
	typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : undefined;

/**
 * Model-written options, loosely typed: `"Small"`, `3` or `{value, label,
 * description?}` (either of value and label alone will do). Unusable ones
 * and repeated values are dropped.
 */
export function choices(value: unknown): Choice[] {
	if (!Array.isArray(value)) return [];
	const seen = new Set<string>();
	const out: Choice[] = [];
	for (const o of value.flat()) {
		let choice: Choice | null = null;
		if (text(o) !== undefined) choice = { value: text(o)!, label: text(o)! };
		else if (o && typeof o === 'object') {
			const { value: v, label, description } = o as Record<string, unknown>;
			const val = text(v) ?? text(label);
			if (val !== undefined) {
				choice = { value: val, label: text(label) ?? val };
				if (typeof description === 'string' && description) choice.description = description;
			}
		}
		if (choice && !seen.has(choice.value)) {
			seen.add(choice.value);
			out.push(choice);
		}
	}
	return out;
}
