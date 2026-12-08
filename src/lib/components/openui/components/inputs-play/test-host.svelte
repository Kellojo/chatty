<script lang="ts" module>
	import {
		createLibrary,
		createParser,
		createStore,
		evaluate,
		evaluateRoot,
		isElementNode,
		type EvaluationContext,
		type Library
	} from '@openuidev/lang-core';
	import { OPENUI_ROOT, openuiLibrary } from '$lib/openui/library.js';
	import { inputsPlayComponents } from '$lib/openui/defs/inputs-play.js';

	// The shared library plus this group, as it will be once the group joins it.
	const library = createLibrary({
		components: [...Object.values(openuiLibrary.components), ...inputsPlayComponents],
		functions: Object.values(openuiLibrary.functions),
		root: OPENUI_ROOT
	});
	const schema = library.toJSONSchema();
</script>

<script lang="ts">
	/**
	 * Test-only stand-in for the OpenUI renderer while this group isn't in the
	 * shared registry yet: runs `source`, provides the runtime and renders its
	 * root statement with this group's component of that name.
	 */
	import { setOpenUIRuntime } from '../../context.js';
	import RenderNode from '../../render-node.svelte';
	import { inputsPlayRenderers } from './index.js';

	let {
		source,
		streaming = false,
		onMessage = () => {},
		onStore = () => {}
	}: {
		source: string;
		streaming?: boolean;
		onMessage?: (text: string) => void;
		/** Hands the test the program's `$variable` store. */
		onStore?: (store: ReturnType<typeof createStore>) => void;
	} = $props();

	const store = createStore();
	let version = $state(0);
	store.subscribe(() => version++);
	// svelte-ignore state_referenced_locally
	const result = createParser(schema, OPENUI_ROOT).parse(source);
	store.initialize(result.stateDeclarations, {});
	// svelte-ignore state_referenced_locally
	onStore(store);

	const evaluation: EvaluationContext = {
		getState: (name) => store.get(name),
		resolveRef: () => null,
		functions: Object.fromEntries(
			Object.entries(schema.functions ?? {}).map(([name, s]) => [
				name,
				{ ...s, fn: library.functions[name].fn }
			])
		),
		actions: schema.actions
	};

	const root = $derived.by(() => {
		void version;
		return evaluateRoot(result, { ctx: evaluation, library: library as unknown as Library, store });
	});

	setOpenUIRuntime({
		store,
		evaluation,
		get version() {
			return version;
		},
		get streaming() {
			return streaming;
		},
		isPartial: (node) => streaming && node.partial,
		missingToolResult: () => false,
		issueFor: () => undefined,
		claimIssue: () => () => {},
		runAction(action, label) {
			if (streaming) return;
			const steps =
				action && typeof action === 'object' && 'steps' in action
					? (action as { steps: { type: string; [k: string]: unknown }[] }).steps
					: [{ type: 'continue_conversation', message: label }];
			for (const step of steps) {
				if (step.type === 'set')
					store.set(step.target as string, evaluate(step.valueAST as never, evaluation));
				if (step.type === 'continue_conversation') onMessage(step.message as string);
			}
		},
		openUrl: () => {}
	});
</script>

{#if isElementNode(root) && inputsPlayRenderers[root.typeName]}
	{@const Component = inputsPlayRenderers[root.typeName]}
	<Component props={root.props} node={root} />
{:else}
	<RenderNode value={root} />
{/if}
