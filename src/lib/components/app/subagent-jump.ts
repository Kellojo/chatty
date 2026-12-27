// Getting from an overview of the chat's subagents to one's row in the timeline.

import { tick } from 'svelte';

/** The subagent's row in the timeline, if it's rendered (not folded away). */
export function subagentRow(root: HTMLElement, toolCallId: string): HTMLElement | null {
	return root.querySelector<HTMLElement>(`[data-tool-call-id="${CSS.escape(toolCallId)}"]`);
}

/**
 * Where the subagent shows in the timeline: its row, else the folded run of
 * steps holding it, else its message.
 */
export function subagentAnchor(
	root: HTMLElement,
	toolCallId: string,
	messageId: string
): HTMLElement | null {
	return (
		subagentRow(root, toolCallId) ??
		root.querySelector<HTMLElement>(`[data-tool-call-ids~="${CSS.escape(toolCallId)}"]`) ??
		root.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(messageId)}"]`)
	);
}

/**
 * Scrolls to the subagent's row and opens it, where its task, result and
 * links are. A row folded into a collapsed run of steps (or above a live run's
 * latest ones) is unfolded first; without a row, its message is shown.
 * Returns whether it found something to show.
 */
export async function jumpToSubagent(
	root: HTMLElement,
	toolCallId: string,
	messageId: string
): Promise<boolean> {
	let row = subagentRow(root, toolCallId);
	if (!row) {
		const group = root.querySelector<HTMLElement>(
			`[data-tool-call-ids~="${CSS.escape(toolCallId)}"]`
		);
		group?.querySelector<HTMLButtonElement>(':scope > button[aria-expanded="false"]')?.click();
		await tick();
		group?.querySelector<HTMLButtonElement>('[data-show-earlier]')?.click();
		await tick();
		row = subagentRow(root, toolCallId);
	}
	const target =
		row ?? root.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(messageId)}"]`);
	if (!target) return false;
	row?.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')?.click();
	await tick();
	const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
	// Clear of the pane's top edge and an open log's header, so the whole opened row shows.
	target.style.scrollMarginTop = '4.5rem';
	target.style.scrollMarginBottom = '1.5rem';
	target.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
	if (!reduce) {
		target.animate(
			[{ boxShadow: '0 0 0 2px var(--ring)' }, { boxShadow: '0 0 0 2px transparent' }],
			{ duration: 1400, delay: 250, easing: 'ease-in' }
		);
	}
	return true;
}
