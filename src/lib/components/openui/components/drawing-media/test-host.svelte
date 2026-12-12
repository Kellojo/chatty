<script lang="ts">
	// Test-only: mounts one OpenUI component under a stub runtime, the way the
	// renderer would, so specs can render this group before it joins the registry.
	import { setContext, type Component } from 'svelte';
	import { createStore, type ElementNode } from '@openuidev/lang-core';
	import { setOpenUIRuntime, type OpenUIComponentProps } from '../../context.js';
	import { setToolResultsContext, type ToolResultScope } from '$lib/openui/tool-results.js';
	import {
		setTrustedImageHosts,
		type TrustedImageHosts
	} from '$lib/state/trusted-image-hosts.svelte.js';

	let {
		component: Rendered,
		node,
		streaming = false,
		opened = [],
		toolResults = null,
		trustedHosts,
		conversationId = null
	}: {
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		component: Component<OpenUIComponentProps<any>>;
		node: ElementNode;
		streaming?: boolean;
		/** Receives every URL the component asks to open. */
		opened?: string[];
		/** The reply's tool calls, as a chat reply's markdown hands them down. */
		toolResults?: ToolResultScope | null;
		/** The app's trusted image hosts; without them there is no "Always load". */
		trustedHosts?: TrustedImageHosts;
		/** The chat it renders in, as a reply's markdown sets it: workspace files load from it. */
		conversationId?: string | null;
	} = $props();

	// svelte-ignore state_referenced_locally
	setContext('conversationId', conversationId);

	// svelte-ignore state_referenced_locally
	if (trustedHosts) setTrustedImageHosts(trustedHosts);

	setToolResultsContext({
		get scope() {
			return toolResults;
		},
		get streaming() {
			return streaming;
		}
	});

	const store = createStore();
	setOpenUIRuntime({
		store,
		evaluation: { getState: (name) => store.get(name), resolveRef: () => null },
		version: 0,
		get streaming() {
			return streaming;
		},
		isPartial: (node) => streaming && node.partial,
		missingToolResult: () => false,
		issueFor: () => undefined,
		claimIssue: () => () => {},
		runAction: () => {},
		openUrl: (url) => opened.push(url)
	});
</script>

<Rendered props={node.props} {node} />
