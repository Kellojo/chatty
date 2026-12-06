const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar date written "YYYY-MM-DD" (no 2026-02-30), or undefined. */
export function isoDate(value: unknown): string | undefined {
	if (typeof value !== 'string' || !DATE.test(value)) return undefined;
	const [y, m, d] = value.split('-').map(Number);
	const date = new Date(Date.UTC(y, m - 1, d));
	return date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? value : undefined;
}

/** How a date reads aloud and in messages: "Mar 4, 2026" in the reader's locale. */
export function spokenDate(value: string): string {
	const [y, m, d] = value.split('-').map(Number);
	return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, {
		month: 'short',
		day: 'numeric',
		year: 'numeric',
		timeZone: 'UTC'
	});
}

/** Why a date falls outside min..max, or undefined. ISO dates compare in date order. */
export function outOfRange(value: string, min?: string, max?: string): string | undefined {
	if (min && value < min) return `Choose ${spokenDate(min)} or later`;
	if (max && value > max) return `Choose ${spokenDate(max)} or earlier`;
	return undefined;
}
