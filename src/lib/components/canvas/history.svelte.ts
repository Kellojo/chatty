// Local undo/redo of the user's own board edits in this tab (PLAN.md §6.5). AI ops never enter
// it; a step whose items someone else changed since (the AI, another tab) is skipped with a note.
/* eslint-disable svelte/prefer-svelte-reactivity -- bookkeeping maps/sets local to a gesture or save; nothing renders from them */
import { itemLabel, type BoardItem } from '$lib/boards/items.js';
import type { BoardOp } from '$lib/boards/ops.js';
import type { BoardStore } from './board-store.svelte.js';

export interface HistoryEntry {
	/** Ops that undo the step. */
	undo: BoardOp[];
	/** Ops that do the step again after an undo. */
	redo: BoardOp[];
	/** Every item the step touched (for the "changed since" check). */
	ids: string[];
}

/** Item state before a step: undefined = didn't exist. */
export type Before = ReadonlyMap<string, BoardItem | undefined>;

const PLACEMENT_KEYS = ['x', 'y', 'w', 'h', 'rotation', 'parentId'] as const;

/**
 * The ops that revert `ops`, given each touched item's state before them (and frames' children,
 * for deleting a frame). Null when a step can't be reverted (e.g. new HTML content).
 */
export function invertOps(ops: readonly BoardOp[], before: Before): BoardOp[] | null {
	const out: BoardOp[][] = [];
	for (const op of ops) {
		const prev = 'id' in op && op.id ? before.get(op.id) : undefined;
		switch (op.op) {
			case 'add':
				if (!op.id) return null;
				out.push([{ op: 'delete', id: op.id }]);
				break;
			case 'update': {
				if (!prev) return null;
				const inv: Extract<BoardOp, { op: 'update' }> = { op: 'update', id: op.id };
				for (const k of PLACEMENT_KEYS) {
					if (op[k] !== undefined) (inv as Record<string, unknown>)[k] = prev[k];
				}
				if (op.order || op.z !== undefined) inv.z = prev.z;
				if (op.props) {
					inv.props = Object.fromEntries(Object.keys(op.props).map((k) => [k, prev.props[k]]));
				}
				out.push([inv]);
				break;
			}
			case 'delete': {
				if (!prev) return null;
				const steps: BoardOp[] = [{ op: 'restore', id: op.id }];
				if (prev.type === 'frame') {
					for (const child of before.values()) {
						if (child?.parentId !== op.id) continue;
						steps.push(
							op.withChildren
								? { op: 'restore', id: child.id }
								: { op: 'update', id: child.id, parentId: op.id }
						);
					}
				}
				out.push(steps);
				break;
			}
			case 'restore':
				out.push([{ op: 'delete', id: op.id }]);
				break;
			case 'selectVersion':
				if (!prev?.html) return null;
				out.push([{ op: 'selectVersion', id: op.id, n: prev.html.n }]);
				break;
			case 'setHtml':
				return null;
		}
	}
	return out.reverse().flat();
}

/** The ops that redo `ops` after they were undone: added items come back with `restore`. */
export function redoOps(ops: readonly BoardOp[]): BoardOp[] {
	return ops.map((op) => (op.op === 'add' && op.id ? { op: 'restore', id: op.id } : op));
}

const MAX_STEPS = 200;

export class History {
	undoStack = $state<HistoryEntry[]>([]);
	redoStack = $state<HistoryEntry[]>([]);
	canUndo = $derived(this.undoStack.length > 0);
	canRedo = $derived(this.redoStack.length > 0);

	constructor(
		private store: BoardStore,
		private notify: (message: string) => void = () => {}
	) {}

	/**
	 * The state of `ids` now (plus frames' children), to pass to `run` when the store is changed
	 * live before the ops are sent (dragging).
	 */
	capture(ids: Iterable<string>): Map<string, BoardItem | undefined> {
		const out = new Map<string, BoardItem | undefined>();
		for (const id of ids) {
			const it = this.store.get(id);
			out.set(id, it ? ($state.snapshot(it) as BoardItem) : undefined);
			if (it?.type === 'frame') {
				for (const c of this.store.list)
					if (c.parentId === id) out.set(c.id, $state.snapshot(c) as BoardItem);
			}
		}
		return out;
	}

	/** Applies and saves the user's ops as one undo step. */
	async run(ops: BoardOp[], before?: Before): Promise<boolean> {
		if (ops.length === 0) return true;
		const prior = before ?? this.capture(ops.flatMap((o) => ('id' in o && o.id ? [o.id] : [])));
		const undo = invertOps(ops, prior);
		const result = await this.store.commit(ops);
		if (!result) return false;
		if (undo) {
			const ids = new Set<string>([...prior.keys(), ...result.created]);
			for (const it of result.items) ids.add(it.id);
			for (const id of result.deleted) ids.add(id);
			this.undoStack.push({ undo, redo: redoOps(ops), ids: [...ids] });
			if (this.undoStack.length > MAX_STEPS) this.undoStack.shift();
			this.redoStack = [];
		}
		return true;
	}

	undo(): Promise<boolean> {
		return this.step(this.undoStack, this.redoStack, 'undo');
	}

	redo(): Promise<boolean> {
		return this.step(this.redoStack, this.undoStack, 'redo');
	}

	clear(): void {
		this.undoStack = [];
		this.redoStack = [];
	}

	private async step(
		from: HistoryEntry[],
		to: HistoryEntry[],
		dir: 'undo' | 'redo'
	): Promise<boolean> {
		await this.store.idle();
		const entry = from.pop();
		if (!entry) return false;
		const changed = this.store.unchangedSinceOwnWrite(entry.ids);
		if (changed.length > 0) {
			const it = this.store.get(changed[0]) ?? this.store.deletedItem(changed[0]);
			const name = it ? `“${itemLabel(it)}”` : 'an item';
			this.notify(`Skipped ${dir}: ${name} was changed since`);
			return false;
		}
		const result = await this.store.commit(dir === 'undo' ? entry.undo : entry.redo);
		if (!result) return false;
		to.push(entry);
		return true;
	}
}
