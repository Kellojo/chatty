import { getContext, setContext } from 'svelte';
import {
	resolveStateField,
	type ActionPlan,
	type ElementNode,
	type EvaluationContext,
	type Store
} from '@openuidev/lang-core';

/**
 * What an OpenUI program's components share: its `$variable` store, the
 * context expressions are evaluated in, and how clicks run actions.
 */
export interface OpenUIRuntime {
	store: Store;
	evaluation: EvaluationContext;
	/** Bumped on every store change; read it to re-derive from the store. */
	readonly version: number;
	/** The program is still streaming: inputs are shown but not interactive yet. */
	readonly streaming: boolean;
	/**
	 * This part is still being written. The parser marks every part of a
	 * program partial while any statement is unfinished; only the parts of the
	 * statement being written are, so a finished widget doesn't drop back to
	 * its loading state while a later statement streams.
	 */
	isPartial(node: ElementNode): boolean;
	/**
	 * An `@Tool(…)` in this part found no result: the warning row names the
	 * cause, so the part shows nothing rather than its own error.
	 */
	missingToolResult(node: ElementNode): boolean;
	/** The finished program's plain-language reason this part's values didn't fit, if any. */
	issueFor(node: ElementNode): string | undefined;
	/** The part shows its own error card: its issue leaves the warning row. Returns the undo. */
	claimIssue(node: ElementNode): () => void;
	/** Runs a Button's action; without one, its label goes to the assistant. */
	runAction(action: unknown, label: string): void;
	/** Opens a URL after the user confirms it (the link-safety dialog). */
	openUrl(url: string): void;
}

const KEY = Symbol('openui-runtime');

export function setOpenUIRuntime(runtime: OpenUIRuntime): void {
	setContext(KEY, runtime);
}

export function getOpenUIRuntime(): OpenUIRuntime {
	const runtime = getContext<OpenUIRuntime | undefined>(KEY);
	if (!runtime) throw new Error('OpenUI components must render inside an OpenUI renderer');
	return runtime;
}

/** The props every library component gets: evaluated props and its parsed node. */
export interface OpenUIComponentProps<P = Record<string, unknown>> {
	props: P;
	node: ElementNode;
}

/** A form value: bound to a `$variable`, or local to the component when written as a literal. */
export interface Field<T> {
	value: T;
	set(value: T): void;
}

/**
 * Resolves a `$binding<T>` prop: a `$variable` reads and writes the store; a
 * literal keeps the user's edits under the component's own id.
 */
export function resolveField<T>(
	runtime: OpenUIRuntime,
	node: ElementNode,
	binding: unknown
): Field<T> {
	void runtime.version; // re-resolve whenever the store changes
	const key = `__field:${node.componentId ?? node.statementId ?? node.typeName}`;
	const field = resolveStateField<T>(
		key,
		binding,
		runtime.store,
		runtime.evaluation,
		(name) => runtime.store.get(name),
		(name, value) => runtime.store.set(name, value)
	);
	return { value: field.value, set: field.setValue };
}

export function isActionPlan(value: unknown): value is ActionPlan {
	return (
		typeof value === 'object' &&
		value !== null &&
		Array.isArray((value as { steps?: unknown }).steps)
	);
}

/**
 * What a Link or @OpenUrl may open: an absolute http(s) URL, normalized, or
 * null. The model writes these, so `javascript:`, `data:` and the like (also
 * disguised with case, whitespace or control characters, which the URL parser
 * strips) never reach the link-safety dialog or `window.open`. No `mailto:`:
 * the dialog names the destination host, and a mail link has none.
 */
export function safeUrl(url: unknown): string | null {
	if (typeof url !== 'string' || !URL.canParse(url.trim())) return null;
	const parsed = new URL(url.trim());
	return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
}
