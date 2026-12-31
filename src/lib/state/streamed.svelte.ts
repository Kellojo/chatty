/**
 * Reads page data that a load may stream (see `orStream` on the server): the value
 * itself when it came with the page, else what the promise resolves to. Until a
 * reload's new promise has settled, `current` stays what it was, so nothing
 * flickers; `pending` tells the two apart. If a stream breaks off, `current` stays too.
 */
export function streamed<T>(source: () => T | Promise<T>): {
	readonly current: T | undefined;
	readonly pending: boolean;
} {
	const latest = $derived(source());
	let settled = $state.raw<{ of: unknown; value: T | undefined }>();

	$effect.pre(() => {
		const of = latest;
		if (!(of instanceof Promise)) {
			settled = { of, value: of };
			return;
		}
		let superseded = false;
		of.then(
			(value) => {
				if (!superseded) settled = { of, value };
			},
			() => {
				if (!superseded) settled = { of, value: settled?.value };
			}
		);
		return () => {
			superseded = true;
		};
	});

	return {
		get current() {
			return latest instanceof Promise ? settled?.value : latest;
		},
		get pending() {
			return latest instanceof Promise && settled?.of !== latest;
		}
	};
}
