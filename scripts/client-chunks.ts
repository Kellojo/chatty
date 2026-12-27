// Chunk layout of the client build (vite.config.ts).
//
// By default every icon and small helper that two pages share becomes a file of its
// own, so opening a page took 130-200 requests. The app has a clear shape instead:
// what every page needs (the root layout) and what the signed-in shell adds (the app
// layout). Each becomes one file. What pages share beyond that is grouped by the pages
// that use it.
//
// Only follows static imports, so lazily loaded parts stay out of these files.

/** The part of rolldown's chunking context this needs. */
interface ChunkingContext {
	getModuleInfo(id: string): { importedIds: readonly string[] } | null;
}

/**
 * SvelteKit's starter: it sets the page's data, then imports the client. Kept apart from
 * the rest, or the app's modules would run before that data is there.
 */
const START = /\/client\/entry\.js$/;
/** What every page loads. */
const CORE =
	/\/client-optimized\/app\.js$|\/client\/client-entry\.js$|\/src\/routes\/\+layout\.svelte$/;
/** What every signed-in page loads as well. */
const SHELL = /\/src\/routes\/\(app\)\/\+layout\.svelte$/;
/** Pages without the shell (login, signup, onboarding, …). */
const OUTSIDE_SHELL = /\/src\/routes\/(?!\(app\)\/).*\+(page|layout|error)\.svelte$/;

/**
 * Index files that re-export a whole library. The layers are worked out before unused
 * code is dropped, so following these would put every component of the library in
 * every page. Left out, the parts a page really uses are still bundled with it.
 */
const BARREL = /\/node_modules\/(?:bits-ui|svelte-sonner)\/dist\/(?:.*\/)?(?:index|exports)\.js$/;

/**
 * The layers, most shared first; a module goes to the first one it's in. A chunk also
 * takes in whatever its modules import, so each layer has to be complete: everything
 * its modules import is in it or in one before it. `base` is there for that: the
 * shell's modules that pages outside it need too.
 */
const LAYERS = ['start', 'core', 'base', 'shell'] as const;
type Layer = (typeof LAYERS)[number];

/** Chunk groups for rolldown's `codeSplitting`. */
export function chunkGroups() {
	const known = new Set<string>();
	let layers: Map<string, Layer> | undefined;

	return [
		...LAYERS.map((layer, index) => ({
			debugName: layer,
			priority: LAYERS.length - index,
			// Called for every module before the first `name` call (see rolldown's docs).
			test(id: string): boolean {
				known.add(id);
				return true;
			},
			name(id: string, ctx: ChunkingContext): string | null {
				layers ??= assignLayers(known, ctx);
				return layers.get(id) === layer ? layer : null;
			}
		})),
		{
			name: 'shared',
			// Only what pages import up front.
			tags: ['$initial' as const],
			minShareCount: 2,
			entriesAware: true,
			// Folds tiny groups into the closest one: fewer requests, a little unused code.
			entriesAwareMergeThreshold: 1500
		}
	];
}

function assignLayers(known: ReadonlySet<string>, ctx: ChunkingContext): Map<string, Layer> {
	/** Everything the modules matching `roots` import, directly or not, and they themselves. */
	function reach(roots: RegExp): Set<string> {
		const seen = new Set<string>();
		const stack = [...known].filter((id) => roots.test(id.replaceAll('\\', '/')));
		while (stack.length > 0) {
			const id = stack.pop()!;
			if (seen.has(id)) continue;
			seen.add(id);
			if (BARREL.test(id.replaceAll('\\', '/'))) continue;
			stack.push(...(ctx.getModuleInfo(id)?.importedIds ?? []));
		}
		return seen;
	}

	const core = reach(CORE);
	const outside = reach(OUTSIDE_SHELL);
	const layers = new Map<string, Layer>();
	for (const id of reach(SHELL)) layers.set(id, outside.has(id) ? 'base' : 'shell');
	for (const id of core) layers.set(id, 'core');
	// The starter itself stays in its own entry file, where SvelteKit looks for it.
	for (const id of reach(START)) {
		if (!START.test(id.replaceAll('\\', '/'))) layers.set(id, 'start');
	}
	return layers;
}
