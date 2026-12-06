<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import RenderNode from '../../render-node.svelte';
	import { getOpenUIRuntime, isActionPlan, type OpenUIComponentProps } from '../../context.js';
	import { BUTTON } from '../controls.js';
	import { str } from '../values.js';

	let {
		props
	}: OpenUIComponentProps<{ children?: unknown; action?: unknown; submitLabel?: unknown }> =
		$props();

	const runtime = getOpenUIRuntime();
	const submittable = $derived(isActionPlan(props.action));
	const submitLabel = $derived(str(props.submitLabel)?.trim() || 'Submit');

	/**
	 * The submit button, or Enter in a one-line field. The fields write their
	 * `$variables` as the user types, so the action (`@ToAssistant("…" + $name)`)
	 * reads them as they stand. Other Buttons inside are type="button": they run
	 * their own action only.
	 */
	function onsubmit(event: SubmitEvent) {
		event.preventDefault();
		if (submittable && !runtime.streaming) runtime.runAction(props.action, submitLabel);
	}
</script>

<!-- One column (as wide as its Card, in one): its one-line fields drop their own width cap and
     fill it, like the rest. In a Card it sits 16px under the header, its own gap between fields. -->
<form
	class="flex w-full max-w-md min-w-0 flex-col gap-4 in-data-openui-card:max-w-none in-data-openui-card:pt-1 [&_.openui-field]:max-w-none"
	novalidate
	{onsubmit}
>
	<RenderNode value={props.children} />
	{#if submittable}
		<Button type="submit" class="mt-2 {BUTTON}" disabled={runtime.streaming}>{submitLabel}</Button>
	{/if}
</form>
