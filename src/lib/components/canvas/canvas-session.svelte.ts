// The shared state between the canvas (the board editor) and ChatView's canvas layout (composer
// chips, reply card, drawer). The chat page creates one per open canvas and hands it to both, so
// ChatView never needs to know what a board is (docs/canvas/PLAN.md §5).
import type { BoardContext } from '$lib/boards/context.js';
import type { BoardItemType } from '$lib/boards/items.js';

export interface CanvasChip {
	id: string;
	type: BoardItemType;
	label: string;
}

export class CanvasSession {
	/** The selected items, as composer chips (the canvas keeps this in sync). */
	chips = $state<CanvasChip[]>([]);
	/** The visible board area in board coordinates (the canvas keeps this in sync). */
	viewport = $state<BoardContext['viewport']>(undefined);
	/** Whether the chat drawer (the full transcript) is open. */
	drawerOpen = $state(false);
	/**
	 * Height of what floats over the board's bottom edge (ChatView keeps it in sync): the
	 * composer and the reply card above it. The canvas keeps its own controls above it.
	 */
	bottomChrome = $state(0);

	/** Set by the canvas: removes an item from the selection (a chip's ✕). */
	deselect: (id: string) => void = () => {};
	/** Set by the canvas: zooms to and highlights what an AI turn changed. */
	showTurn: (turnId: string) => void = () => {};
	/** Set by the canvas: whether an AI turn changed anything on the board. */
	turnHasChanges: (turnId: string) => boolean = () => false;

	/** What goes into the chat request body (`requestExtras`): read at send time. */
	requestExtras(): Record<string, unknown> {
		const board: BoardContext = { selected: this.chips.map((c) => c.id), viewport: this.viewport };
		return { board };
	}
}
