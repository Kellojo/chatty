/**
 * A Map's `markers`, whichever way a program gave them: written out as marker
 * objects, or `@Tool("search_places")`, which resolves to the tool's
 * `{places: [...]}` (see the websearch server) with `coordinates: [lat, lng]`
 * and a rating like "4.6/5 (812 reviews)". Places become markers here, so the
 * map widget only ever sees markers. Shared and server-free.
 */

const rec = (v: unknown): Record<string, unknown> | null =>
	typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** "4.6/5 (812 reviews)" or "8.8/10" as a rating out of 5; a number as it is. */
function rating(v: unknown): number | undefined {
	if (finite(v)) return v;
	if (typeof v !== 'string') return undefined;
	const m = /^\s*(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+(?:\.\d+)?))?/.exec(v);
	if (!m) return undefined;
	const value = Number(m[1]);
	const best = m[2] ? Number(m[2]) : 5;
	if (!(best > 0) || value > best) return undefined;
	return best === 5 ? value : Math.round((value / best) * 50) / 10;
}

/** The "(812 reviews)" in a rating string, as a count. */
function reviewCount(v: unknown): number | undefined {
	if (typeof v !== 'string') return undefined;
	const m = /\(\s*([\d,]+)\s+reviews?\s*\)/i.exec(v);
	const count = m ? Number(m[1].replaceAll(',', '')) : NaN;
	return Number.isSafeInteger(count) ? count : undefined;
}

/** One search_places place as a marker; anything else (a marker already) as it is. */
function toMarker(item: unknown): unknown {
	const place = rec(item);
	const coords = place?.coordinates;
	if (!place || !Array.isArray(coords) || !finite(coords[0]) || !finite(coords[1])) return item;
	const marker: Record<string, unknown> = { ...place, lat: coords[0], lng: coords[1] };
	delete marker.coordinates;
	delete marker.rating;
	const stars = rating(place.rating);
	if (stars !== undefined) marker.rating = stars;
	const count = stars !== undefined ? reviewCount(place.rating) : undefined;
	if (count !== undefined) marker.reviewCount = count;
	return marker;
}

/**
 * The markers in a Map's `markers` value: a list of markers or places, or a
 * tool result holding one (`{places}`, `{markers}`). Empty when there is none.
 */
export function toMapMarkers(value: unknown): unknown[] {
	const obj = rec(value);
	const list = Array.isArray(value)
		? value
		: Array.isArray(obj?.places)
			? obj.places
			: Array.isArray(obj?.markers)
				? obj.markers
				: [];
	return list.map(toMarker);
}
