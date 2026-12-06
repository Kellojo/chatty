// A "nice" value axis for the chart widget: a rounded domain that always includes
// zero and ends on a labelled tick, so the highest point never floats above the
// top gridline without a label.

export type NiceScale = { domain: [number, number]; ticks: number[] };

/** Rounds a raw tick step up to 1, 2, 2.5 or 5 times a power of ten. */
function niceStep(raw: number): number {
	const mag = 10 ** Math.floor(Math.log10(raw));
	const norm = raw / mag;
	const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
	return nice * mag;
}

/** Domain and tick values (about `count` intervals) covering `values` and zero. */
export function niceScale(values: number[], count = 4): NiceScale {
	const finite = values.filter((v) => Number.isFinite(v));
	let min = Math.min(0, ...finite);
	let max = Math.max(0, ...finite);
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
