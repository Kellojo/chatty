import { whenIdle } from '$lib/hydration.js';

type NumberFlowModule = typeof import('@number-flow/svelte');

let loaded = $state.raw<NumberFlowModule | null>(null);
let requested = false;

/** The digit animation, once it has loaded; null before (show plain text). Reactive. */
export function numberFlow(): NumberFlowModule | null {
	return loaded;
}

/** Loads it when the page is idle. If that fails, numbers just don't animate. */
export function loadNumberFlow(): void {
	if (requested) return;
	requested = true;
	whenIdle(() => {
		import('@number-flow/svelte').then(
			(module) => (loaded = module),
			() => (requested = false)
		);
	});
}
