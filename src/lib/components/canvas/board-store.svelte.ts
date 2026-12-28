// The open board on the client: items by id, the board version, server snapshots and
// `board.updated` events, and the user's edits (applied optimistically, then POSTed as ops).
// Online-only (PLAN.md §7 Phase 1a): a failed save shows a toast and refetches the board.
/* eslint-disable svelte/prefer-svelte-reactivity -- bookkeeping maps/sets local to a gesture or save; nothing renders from them */
import { SvelteSet } from 'svelte/reactivity';
import {
	ITEM_SIZES,
	parseItemProps,
	type BoardItem,
	type BoardSnapshot
} from '$lib/boards/items.js';
import type { BoardOp } from '$lib/boards/ops.js';

export interface BoardUpdate {
	boardId: string;
	version: number;
	items: BoardItem[];
	deleted: string[];
	turnId?: string | null;
}

export interface CommitResult {
	version: number;
	items: BoardItem[];
	deleted: string[];
	created: string[];
}

export interface BoardStoreOptions {
	fetch?: typeof fetch;
	/** Shows an error to the user (a toast in the app). */
	onError?: (message: string) => void;
	/** How long new AI items keep their "fresh" (pop-in) mark. */
	freshMs?: number;
}

const byZ = (a: BoardItem, b: BoardItem) =>
	Number(b.type === 'frame') - Number(a.type === 'frame') || a.z - b.z;

async function errorMessage(res: Response): Promise<string> {
	try {
		const body = (await res.json()) as { message?: string };
		if (body?.message) return body.message;
	} catch {
		// Not JSON.
	}
	return `HTTP ${res.status}`;
}

export class BoardStore {
	readonly boardId: string;
	version = $state(0);
	items = $state<Record<string, BoardItem>>({});
	/** All items, frames first, then by z. */
	list = $derived(Object.values(this.items).sort(byZ));
	/** Items an AI turn just added (they pop in). */
	fresh = new SvelteSet<string>();
	/** The turn of the latest AI change. */
	lastTurnId = $state<string | null>(null);

	/** Item ids each AI turn touched (from board.updated events seen by this tab). */
	private turnItems = new Map<string, Set<string>>();
	/** The version of each item after this tab's own last write to it (null: we deleted it). */
	private ownVersions = new Map<string, number | null>();
	/** Deleted items, so an optimistic restore has something to show. */
	private graveyard = new Map<string, BoardItem>();
	/** Saves run one after another, in the order the user made them. */
	private queue: Promise<unknown> = Promise.resolve();
	/** Op batches shown locally but not saved yet; re-applied on top of newer server rows. */
	private pending: BoardOp[][] = [];
	private refetchTimer: ReturnType<typeof setTimeout> | null = null;
	private fetcher: typeof fetch;
	private onError: (message: string) => void;
	private freshMs: number;

	constructor(snapshot: BoardSnapshot, options: BoardStoreOptions = {}) {
		this.boardId = snapshot.id;
		this.fetcher = options.fetch ?? ((...args) => fetch(...args));
		this.onError = options.onError ?? ((m) => console.error(m));
		this.freshMs = options.freshMs ?? 700;
		this.load(snapshot);
	}

	get(id: string): BoardItem | undefined {
		return this.items[id];
	}

	/** Replaces everything with a server snapshot (ignored if older than what we have). */
	load(snapshot: BoardSnapshot): void {
		if (snapshot.version < this.version) return;
		this.items = Object.fromEntries(snapshot.items.map((i) => [i.id, i]));
		this.version = snapshot.version;
		this.rebase();
	}

	/**
	 * A `board.updated` event. Versions we already have are ignored; a gap (we missed an event)
	 * refetches the whole board instead of applying a partial change.
	 */
	applyEvent(e: BoardUpdate): 'ignored' | 'applied' | 'refetch' {
		if (e.boardId !== this.boardId) return 'ignored';
		if (e.turnId) this.noteTurn(e.turnId, [...e.items.map((i) => i.id), ...e.deleted]);
		if (e.version <= this.version) return 'ignored';
		if (e.version > this.version + 1) {
			void this.refetch();
			return 'refetch';
		}
		if (e.turnId) {
			for (const it of e.items) if (!this.items[it.id]) this.markFresh(it.id);
		}
		this.merge(e.items, e.deleted);
		this.version = e.version;
		this.rebase();
		return 'applied';
	}

	/**
	 * Picks up changes whose events this tab missed. Silent: nothing the user did depends on it,
	 * and the next event or catch-up tries again.
	 */
	async catchUp(): Promise<void> {
		try {
			const res = await this.fetcher(`/api/boards/${this.boardId}`);
			if (!res.ok) return;
			const snapshot = (await res.json()) as BoardSnapshot;
			if (snapshot.version > this.version) this.load(snapshot);
		} catch {
			// Offline.
		}
	}

	/** Loads the board again (after a gap or a failed save). */
	async refetch(): Promise<void> {
		if (this.refetchTimer) {
			clearTimeout(this.refetchTimer);
			this.refetchTimer = null;
		}
		try {
			const res = await this.fetcher(`/api/boards/${this.boardId}`);
			if (!res.ok) throw new Error(await errorMessage(res));
			this.load((await res.json()) as BoardSnapshot);
		} catch (e) {
			this.onError(`Couldn't load the board: ${e instanceof Error ? e.message : String(e)}`);
		}
	}

	/** Shows `ops` right away, then saves them. Resolves with the server's answer, or null on failure. */
	commit(ops: BoardOp[]): Promise<CommitResult | null> {
		for (const op of ops) this.applyLocal(op);
		this.pending.push(ops);
		const run = this.queue.then(() => this.send(ops));
		this.queue = run.catch(() => null);
		return run;
	}

	/** Resolves once every save started so far has finished. */
	idle(): Promise<void> {
		return this.queue.then(() => undefined);
	}

	/**
	 * Whether every item in `ids` is still as this tab last wrote it, i.e. nobody else (the AI,
	 * another tab) changed it since. Items this tab never wrote count as unchanged.
	 */
	unchangedSinceOwnWrite(ids: Iterable<string>): string[] {
		const changed: string[] = [];
		for (const id of ids) {
			const own = this.ownVersions.get(id);
			if (own === undefined) continue;
			const cur = this.items[id];
			if (own === null ? cur !== undefined : cur?.version !== own) changed.push(id);
		}
		return changed;
	}

	/** A deleted item as it was (for labels). */
	deletedItem(id: string): BoardItem | undefined {
		return this.graveyard.get(id);
	}

	/** Item ids an AI turn changed (seen live in this tab, or still badged). */
	turnIds(turnId: string): string[] {
		const ids = new Set(this.turnItems.get(turnId) ?? []);
		for (const it of this.list) if (it.aiTurnId === turnId) ids.add(it.id);
		return [...ids].filter((id) => this.items[id]);
	}

	hasTurnChanges(turnId: string): boolean {
		return (
			(this.turnItems.get(turnId)?.size ?? 0) > 0 || this.list.some((i) => i.aiTurnId === turnId)
		);
	}

	private noteTurn(turnId: string, ids: string[]): void {
		const set = this.turnItems.get(turnId) ?? new Set<string>();
		for (const id of ids) set.add(id);
		this.turnItems.set(turnId, set);
		this.lastTurnId = turnId;
	}

	private markFresh(id: string): void {
		this.fresh.add(id);
		setTimeout(() => this.fresh.delete(id), this.freshMs);
	}

	private async send(ops: BoardOp[]): Promise<CommitResult | null> {
		const done = () => {
			const i = this.pending.indexOf(ops);
			if (i >= 0) this.pending.splice(i, 1);
		};
		try {
			const res = await this.fetcher(`/api/boards/${this.boardId}/ops`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ ops })
			});
			if (!res.ok) throw new Error(await errorMessage(res));
			const result = (await res.json()) as CommitResult;
			done();
			for (const it of result.items) this.ownVersions.set(it.id, it.version);
			for (const id of result.deleted) this.ownVersions.set(id, null);
			this.merge(result.items, result.deleted);
			if (result.version === this.version + 1) this.version = result.version;
			else if (result.version > this.version + 1) this.scheduleRefetch();
			this.rebase();
			return result;
		} catch (e) {
			done();
			this.onError(`Couldn't save the change: ${e instanceof Error ? e.message : String(e)}`);
			await this.refetch();
			return null;
		}
	}

	private scheduleRefetch(): void {
		if (this.refetchTimer) return;
		// Usually the missed event arrives right away; refetch only if it doesn't.
		this.refetchTimer = setTimeout(() => {
			this.refetchTimer = null;
			void this.refetch();
		}, 400);
	}

	/** Re-applies unsaved edits on top of rows that just came from the server. */
	private rebase(): void {
		for (const batch of this.pending) for (const op of batch) this.applyLocal(op);
	}

	/** Takes newer item rows (by item version) and removes deleted ones. */
	private merge(items: readonly BoardItem[], deleted: readonly string[]): void {
		for (const it of items) {
			const local = this.items[it.id];
			if (!local || it.version >= local.version) this.items[it.id] = it;
		}
		for (const id of deleted) {
			const local = this.items[id];
			if (local) this.graveyard.set(id, $state.snapshot(local) as BoardItem);
			delete this.items[id];
		}
	}

	/** The optimistic version of an op (the server's answer replaces it). */
	applyLocal(op: BoardOp): void {
		switch (op.op) {
			case 'add': {
				const id = op.id;
				if (!id || this.items[id]) return; // Without an id it shows once the server answers.
				const size = ITEM_SIZES[op.type];
				let props: Record<string, unknown>;
				try {
					props = parseItemProps(op.type, op.props) as Record<string, unknown>;
				} catch {
					return;
				}
				const zs = this.list.map((i) => i.z);
				const z = op.type === 'frame' ? Math.min(0, ...zs) - 1 : Math.max(0, ...zs) + 1;
				this.items[id] = {
					id,
					type: op.type,
					parentId: op.parentId ?? null,
					x: op.x,
					y: op.y,
					w: Math.max(size.minW, op.w ?? size.w),
					h: Math.max(size.minH, op.h ?? size.h),
					rotation: op.rotation ?? 0,
					z,
					props,
					html: op.type === 'html' ? { versionId: '', n: 1, summary: null, count: 1 } : null,
					createdBy: 'user',
					aiTurnId: null,
					version: 0,
					updatedAt: Date.now()
				};
				return;
			}
			case 'update': {
				const it = this.items[op.id];
				if (!it) return;
				const dx = op.x !== undefined ? op.x - it.x : 0;
				const dy = op.y !== undefined ? op.y - it.y : 0;
				if (op.x !== undefined) it.x = op.x;
				if (op.y !== undefined) it.y = op.y;
				if (op.w !== undefined) it.w = Math.max(ITEM_SIZES[it.type].minW, op.w);
				if (op.h !== undefined) it.h = Math.max(ITEM_SIZES[it.type].minH, op.h);
				if (op.rotation !== undefined) it.rotation = op.rotation;
				if (op.parentId !== undefined) it.parentId = op.parentId;
				if (op.props) it.props = { ...it.props, ...op.props };
				if (op.z !== undefined) it.z = op.z;
				if (op.order === 'front') it.z = Math.max(0, ...this.list.map((i) => i.z)) + 1;
				if (op.order === 'back') it.z = Math.min(0, ...this.list.map((i) => i.z)) - 1;
				it.aiTurnId = null;
				if (it.type === 'frame' && (dx || dy)) {
					for (const c of this.list)
						if (c.parentId === it.id) {
							c.x += dx;
							c.y += dy;
						}
				}
				return;
			}
			case 'selectVersion': {
				const it = this.items[op.id];
				if (it?.html) it.html = { ...it.html, n: op.n, summary: null };
				return;
			}
			case 'delete': {
				const it = this.items[op.id];
				if (!it) return;
				if (it.type === 'frame') {
					for (const c of this.list)
						if (c.parentId === op.id) {
							if (op.withChildren) {
								this.graveyard.set(c.id, $state.snapshot(c) as BoardItem);
								delete this.items[c.id];
							} else c.parentId = null;
						}
				}
				this.graveyard.set(op.id, $state.snapshot(it) as BoardItem);
				delete this.items[op.id];
				return;
			}
			case 'restore': {
				const it = this.graveyard.get(op.id);
				if (!it || this.items[op.id]) return;
				const parentOk = it.parentId ? !!this.items[it.parentId] : true;
				this.items[op.id] = { ...it, parentId: parentOk ? it.parentId : null };
				return;
			}
			case 'setHtml':
				return;
		}
	}
}
