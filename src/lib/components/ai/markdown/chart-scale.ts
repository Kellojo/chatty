// A "nice" value axis for the chart widget: a rounded domain that ends on a labelled
// tick, so the highest point never floats above the top gridline without a label.
// Bars and areas always start at zero; a line may zoom in on a narrow band of values.

export type NiceScale = { domain: [number, number]; ticks: number[] };

/** Rounds a raw tick step up to 1, 2, 2.5 or 5 times a power of ten. */
function niceStep(raw: number): number {
	const mag = 10 ** Math.floor(Math.log10(raw));
	const norm = raw / mag;
	const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
	return nice * mag;
}

/**
 * Whether a line through `values` reads better without zero on the axis: every value on one
 * side of zero and the smallest at least half the largest (a weight of 80-83 kg, not 0-100).
 */
export function zoomsIn(values: number[]): boolean {
	const finite = values.filter((v) => Number.isFinite(v));
	if (finite.length < 2) return false;
	const lo = Math.min(...finite.map(Math.abs));
	const hi = Math.max(...finite.map(Math.abs));
	const oneSide = finite.every((v) => v > 0) || finite.every((v) => v < 0);
	return oneSide && lo !== hi && lo >= hi / 2;
}

/**
 * Domain and tick values (about `count` intervals) covering `values`, and zero unless
 * `zero` is false; then the range is padded a little so no point sits on the frame.
 */
export function niceScale(values: number[], count = 4, zero = true): NiceScale {
	const finite = values.filter((v) => Number.isFinite(v));
	let min = Math.min(...(zero ? [0] : []), ...finite);
	let max = Math.max(...(zero ? [0] : []), ...finite);
	if (!Number.isFinite(min)) [min, max] = [0, 0];
	if (!zero && min !== max) {
		const pad = (max - min) * 0.1;
		[min, max] = [min - pad, max + pad];
	}
	if (min === max) max = min + 1;
	const step = niceStep((max - min) / count);
	min = Math.floor(min / step) * step;
	max = Math.ceil(max / step) * step;
	const ticks: number[] = [];
	// Rounded to the step's precision so 0.1 + 0.2 style drift never reaches a label.
	const digits = Math.max(0, -Math.floor(Math.log10(step)) + 1);
	for (let i = 0; min + i * step <= max + step / 2; i++) {
		ticks.push(Number((min + i * step).toFixed(digits)));
	}
	return { domain: [min, max], ticks };
}
