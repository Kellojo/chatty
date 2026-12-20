import { getContext, setContext } from 'svelte';

export interface SidebarState {
	readonly mobileOpen: boolean;
	/** Opens the drawer on phones (back to the chat list); a no-op on desktop. */
	showOnPhone(): void;
}

const KEY = Symbol('sidebar');

/**
 * Pages that belong to a conversation (a new chat, a chat, its sub-agents and coding
 * threads): the desktop Inbox panel shows beside these, and the rail's Inbox is current.
 */
export function isChatContext(path: string) {
	return (
		path === '/' ||
		path.startsWith('/chat/') ||
		path.startsWith('/subagents/') ||
		path.startsWith('/t3-thread/')
	);
}

export function setSidebarState(state: SidebarState) {
	setContext(KEY, state);
}

export function getSidebarState(): SidebarState | undefined {
	return getContext<SidebarState | undefined>(KEY);
}

/**
 * Classes for a page's first row (its title). `lift` pulls the row up so it centres on
 * the app's top row (24px on phones, 28px wider): the phone's floating "open sidebar"
 * button, the chat header and the sidebar's own header all sit on that line. `pad`
 * clears that button on phones; desktop always has the rail, so nothing floats there.
 * The row should be `min-h-10 md:min-h-9`.
 */
export function buttonRowClasses() {
	return { lift: 'max-md:-mt-3 md:-mt-3.5', pad: 'pl-10 md:pl-0' };
}
