<script lang="ts">
	// The board editor: wires the store, camera, selection and history to pointer, keyboard,
	// clipboard, drop and right-click input, renders the items and the islands, and keeps the CanvasSession
	// (composer chips, visible area, "Show changes") in sync. On phones the board is view only:
	// it pans and zooms, nothing can be selected or changed.
	import { onMount, tick, untrack } from 'svelte';
	import { MediaQuery, SvelteSet } from 'svelte/reactivity';
	import { mode } from 'mode-watcher';
	import { toast } from 'svelte-sonner';
	import { IMAGE_WIDTHS } from '$lib/boards/image-widths.js';
	import {
		boundsOf,
		findFreeSpot,
		FRAME_LABEL_SPACE,
		overlaps,
		type Rect
	} from '$lib/boards/geometry.js';
	import { itemLabel, type BoardItem, type BoardSnapshot } from '$lib/boards/items.js';
	import type { AddOp, UpdateOp } from '$lib/boards/ops.js';
	import { onServerEvent, onServerEventResync } from '$lib/state/events.svelte.js';
	import {
		copyOps,
		lastCopied,
		pageHtml,
		pageUrl,
		readItems,
		withContents,
		writeItems,
		type CopiedItems
	} from './board-clipboard.js';
	import { BoardStore } from './board-store.svelte.js';
	import BoardItemView from './BoardItemView.svelte';
	import BoardMenu, { type BoardMenuAction, type BoardMenuTarget } from './BoardMenu.svelte';
	import { arrowFromPoints, frameAt, readingOrder, stackingRanks } from './canvas-geometry.js';
	import type { CanvasSession } from './canvas-session.svelte.js';
	import ContextToolbar from './ContextToolbar.svelte';
	import {
		imageSize,
		imageSrc,
		newItemId,
		placeItemOp,
		textNoteOp,
		uploadAttachment
	} from './create.js';
	import { copyImage, originalImage, renderImage, saveFile } from './export-image.js';
	import { History } from './history.svelte.js';
	import { commandFor, isTypingTarget, MOD, type CanvasCommand, type Tool } from './keyboard.js';
	import Minimap from './Minimap.svelte';
	import { Selection } from './selection.svelte.js';
	import SelectionOverlay from './SelectionOverlay.svelte';
	import Toolbar from './Toolbar.svelte';
	import ViewControls from './ViewControls.svelte';
	import {
		DEFAULT_INSETS,
		PinchTracker,
		Viewport,
		wheelZoomFactor,
		type Insets
	} from './viewport.svelte.js';

	let {
		snapshot,
		conversationId,
		session
	}: { snapshot: BoardSnapshot; conversationId: string; session: CanvasSession } = $props();

	const store = new BoardStore(
		untrack(() => snapshot),
		{ onError: (m) => toast.error(m) }
	);
	const viewport = new Viewport();
	const history = new History(store, (m) => toast(m));
	const selection = new Selection(store, viewport, history);
	const pinch = new PinchTracker();

	/** Phones (the shell's mobile layout, or a phone on its side) only pan and zoom the board. */
	const phone = new MediaQuery(
		'(max-width: 767px), ((pointer: coarse) and (max-height: 500px))',
		false
	);
	const readOnly = $derived(phone.current);
	/** Phones and tablets: iOS closes a tab that uses too much memory. */
	const touch = new MediaQuery('(pointer: coarse)', false);
	const lowMemory = $derived(phone.current || touch.current);

	/** Width of ChatView's chat drawer when open (it covers the board's right side). */
	const DRAWER_W = 392;
	/**
	 * Pages in view may use up to `visible` iframes; pages outside the view only load ahead while
	 * fewer than `ahead` are live.
	 */
	const liveLimit = $derived(lowMemory ? { visible: 1, ahead: 0 } : { visible: 32, ahead: 16 });
	/**
	 * How close low-memory devices are zoomed in; null elsewhere. Safari keeps live pages, what
	 * overlaps them, and images in memory at full size however small they are shown, so the memory
	 * needed grows with the board area in view. Pages are only live when `near`, and pictures
	 * before that; images are loaded in a size that suits the distance.
	 */
	const distance = $derived.by(() => {
		if (!lowMemory) return null;
		const z = viewport.z;
		return z < 0.2 ? 'overview' : z < 0.35 ? 'far' : z < 0.7 ? 'mid' : 'near';
	});

	let root = $state<HTMLDivElement | null>(null);
	let fileInput = $state<HTMLInputElement | null>(null);
	let tool = $state<Tool>('select');
	let spaceDown = $state(false);
	let panning = $state<{ cx: number; cy: number; vx: number; vy: number } | null>(null);
	let arrowDraft = $state<{ from: { x: number; y: number }; to: { x: number; y: number } } | null>(
		null
	);
	let editingId = $state<string | null>(null);
	let interactId = $state<string | null>(null);
	let hoverHtml = $state<string | null>(null);
	let menuOpen = $state(false);
	/** What the menu was last opened for; kept while it closes, as some actions run after that. */
	let menu = $state.raw<BoardMenuTarget | null>(null);
	/** The item that holds the board's place in the Tab order. */
	let focusId = $state<string | null>(null);
	let animating = $state(false);
	const flashIds = new SvelteSet<string>();
	let lastPointer: { x: number; y: number } | null = null;
	let cameraReady = $state(false);

	// The chat drawer is a side panel from sm up; on phones it is a bottom sheet over the board.
	const sideDrawer = $derived(session.drawerOpen && viewport.width >= 640);
	/** Clear space above the floating composer stack (and the reply card on it). */
	const bottomClear = $derived(Math.max(DEFAULT_INSETS.bottom, session.bottomChrome + 16));
	const insets = $derived<Insets>({
		...DEFAULT_INSETS,
		// No tool strip to keep clear of when view only.
		left: readOnly ? DEFAULT_INSETS.right : DEFAULT_INSETS.left,
		bottom: bottomClear,
		right: DEFAULT_INSETS.right + (sideDrawer ? DRAWER_W : 0)
	});

	// ---- derived view state ----

	const ranks = $derived(stackingRanks(store.list));
	const tabEntry = $derived(
		focusId && store.items[focusId] ? focusId : (readingOrder(store.list)[0]?.id ?? null)
	);
	/** Items worth mounting: up to a screen away from the visible area, plus anything selected / focused / edited. */
	const mounted = $derived.by(() => {
		const v = viewport.visible;
		const area = { x: v.x - v.w, y: v.y - v.h, w: v.w * 3, h: v.h * 3 };
		return Object.values(store.items).filter(
			(it) =>
				overlaps(area, it) ||
				selection.has(it.id) ||
				it.id === tabEntry ||
				it.id === editingId ||
				it.id === interactId
		);
	});
	const liveHtml = $derived.by(() => {
		const out: string[] = [];
		const add = (id: string | null) => id && !out.includes(id) && out.push(id);
		add(interactId);
		for (const it of selection.items) if (it.type === 'html') add(it.id);
		// A tap counts as hovering, and so does every pinch that starts on a page.
		if (!lowMemory) add(hoverHtml);
		if (distance && distance !== 'near') return new Set(out.slice(0, liveLimit.visible));
		// Then the visible pages, then those just outside (loaded before they scroll in), each
		// nearest first.
		const v = viewport.visible;
		const cx = v.x + v.w / 2;
		const cy = v.y + v.h / 2;
		const dist = (i: BoardItem) => Math.hypot(i.x + i.w / 2 - cx, i.y + i.h / 2 - cy);
		const pages = mounted.filter((i) => i.type === 'html').sort((a, b) => dist(a) - dist(b));
		for (const i of pages) if (out.length < liveLimit.visible && overlaps(v, i)) add(i.id);
		for (const i of pages) if (out.length < liveLimit.ahead && !overlaps(v, i)) add(i.id);
		return new Set(out.slice(0, liveLimit.visible));
	});
	const contextItem = $derived(
		selection.single &&
			!selection.dragging &&
			!selection.marquee &&
			!panning &&
			editingId !== selection.single.id
			? selection.single
			: null
	);
	const gridSize = $derived.by(() => {
		let g = 22 * viewport.z;
		while (g < 10) g *= 4;
		return g;
	});
	const cursor = $derived(
		panning
			? 'grabbing'
			: readOnly || spaceDown || tool === 'hand'
				? 'grab'
				: tool !== 'select'
					? 'crosshair'
					: 'default'
	);

	// ---- camera ----

	function contentBounds(items: readonly BoardItem[] = store.list): Rect | null {
		return boundsOf(
			items.map((i) =>
				i.type === 'frame'
					? { x: i.x, y: i.y - FRAME_LABEL_SPACE, w: i.w, h: i.h + FRAME_LABEL_SPACE }
					: i
			)
		);
	}

	function animateCamera(move: () => void) {
		animating = true;
		move();
		setTimeout(() => (animating = false), 320);
	}

	function fit(animate = true) {
		const b = contentBounds();
		const go = () => {
			if (b) viewport.zoomTo(b, { insets });
			else {
				viewport.z = 1;
				viewport.centerOn(0, 0, insets);
			}
		};
		if (animate) animateCamera(go);
		else go();
	}

	function zoomTo(z: number) {
		animateCamera(() => viewport.setZoom(z, insets));
	}

	/** The middle of the board area not covered by chrome, in board coordinates. */
	function usableCenter(): { x: number; y: number } {
		const sx = insets.left + (viewport.width - insets.left - insets.right) / 2;
		const sy = insets.top + (viewport.height - insets.top - insets.bottom) / 2;
		return viewport.toWorld(sx, sy);
	}

	$effect(() => {
		if (cameraReady || viewport.width === 0 || viewport.height === 0) return;
		untrack(() => {
			if (!viewport.load(store.boardId)) fit(false);
			cameraReady = true;
		});
	});

	$effect(() => {
		void [viewport.x, viewport.y, viewport.z];
		if (!cameraReady) return;
		const t = setTimeout(() => viewport.save(store.boardId), 300);
		return () => clearTimeout(t);
	});

	// ---- session sync ----

	$effect(() => {
		session.chips = selection.items.map((i) => ({ id: i.id, type: i.type, label: itemLabel(i) }));
	});

	$effect(() => {
		if (!cameraReady) return;
		const v = viewport.visible;
		session.viewport = {
			x: Math.round(v.x),
			y: Math.round(v.y),
			w: Math.max(1, Math.round(v.w)),
			h: Math.max(1, Math.round(v.h))
		};
	});

	// Forget selection / editing state for items that went away (deleted here, by the AI, …).
	$effect(() => {
		void store.list;
		untrack(() => {
			selection.prune();
			if (editingId && !store.items[editingId]) editingId = null;
			if (interactId && !store.items[interactId]) interactId = null;
		});
	});

	// Turning view only (a window made narrow, a tablet rotated) leaves nothing half-edited.
	$effect(() => {
		if (!readOnly) return;
		untrack(() => {
			selection.cancel();
			selection.clear();
			arrowDraft = null;
			editingId = null;
			interactId = null;
			tool = 'select';
		});
	});

	function showTurn(turnId: string) {
		const ids = store.turnIds(turnId);
		const items = ids.map((id) => store.items[id]).filter(Boolean);
		const b = contentBounds(items);
		if (!b) {
			toast('Those changes are no longer on the board');
			return;
		}
		animateCamera(() => viewport.zoomTo(b, { insets }));
		for (const id of ids) flashIds.add(id);
		setTimeout(() => {
			for (const id of ids) flashIds.delete(id);
		}, 1400);
	}

	onMount(() => {
		session.deselect = (id) => selection.remove(id);
		session.showTurn = showTurn;
		session.turnHasChanges = (turnId) => store.hasTurnChanges(turnId);
		const offEvent = onServerEvent((e) => {
			if (e.type === 'board.updated' && e.boardId === store.boardId) store.applyEvent(e);
		});
		const catchUp = () => {
			if (document.visibilityState === 'visible') void store.catchUp();
		};
		const offResync = onServerEventResync(catchUp);
		// Phones can drop events while the app is in the background, without a reconnect.
		document.addEventListener('visibilitychange', catchUp);
		// The page's snapshot may be older than the board: it was loaded with the chat, and the AI
		// may have worked on the board since.
		catchUp();

		const el = root!;
		el.addEventListener('wheel', onwheel, { passive: false });
		return () => {
			offEvent();
			offResync();
			document.removeEventListener('visibilitychange', catchUp);
			el.removeEventListener('wheel', onwheel);
			session.deselect = () => {};
			session.showTurn = () => {};
			session.turnHasChanges = () => false;
			session.chips = [];
			session.viewport = undefined;
		};
	});

	// ---- creating items ----

	function setTool(t: Tool) {
		if (t === 'image') {
			fileInput?.click();
			return;
		}
		tool = t;
		arrowDraft = null;
	}

	const frames = () => store.list.filter((i) => i.type === 'frame');
	const noteCount = () => store.list.filter((i) => i.type === 'note').length;

	function createAt(type: 'note' | 'text' | 'frame' | 'html', at: { x: number; y: number }) {
		const op = placeItemOp(type, at, { noteCount: noteCount() });
		if (type !== 'frame') op.parentId = frameAt({ x: op.x, y: op.y, w: op.w!, h: op.h! }, frames());
		tool = 'select';
		void history.run([op]);
		selection.set([op.id!]);
		if (type !== 'html') editingId = op.id!;
	}

	function finishArrow() {
		const d = arrowDraft;
		arrowDraft = null;
		tool = 'select';
		if (!d) return;
		const len = Math.hypot(d.to.x - d.from.x, d.to.y - d.from.y) * viewport.z;
		const to = len < 6 ? { x: d.from.x + 160, y: d.from.y } : d.to;
		const a = arrowFromPoints([
			[d.from.x, d.from.y],
			[to.x, to.y]
		]);
		const op: AddOp = {
			op: 'add',
			id: newItemId('arrow'),
			type: 'arrow',
			x: a.x,
			y: a.y,
			w: a.w,
			h: a.h,
			props: { points: a.points }
		};
		void history.run([op]);
		selection.set([op.id!]);
	}

	/**
	 * Adds images around `at`. Dropped/pasted images land where they were put (stacked 24px apart);
	 * picked ones (`free`) go to the nearest spot clear of other items.
	 */
	async function addImages(files: File[], at: { x: number; y: number }, free = false) {
		let offset = 0;
		for (const file of files) {
			const toastId = toast.loading(`Uploading ${file.name || 'image'}…`);
			try {
				const [size, attachmentId] = await Promise.all([
					imageSize(file),
					uploadAttachment(conversationId, file)
				]);
				let x = Math.round(at.x - size.w / 2 + offset);
				let y = Math.round(at.y - size.h / 2 + offset);
				if (free) ({ x, y } = findFreeSpot(store.list, size.w, size.h, { x, y }));
				const op: AddOp = {
					op: 'add',
					id: newItemId('image'),
					type: 'image',
					x,
					y,
					w: size.w,
					h: size.h,
					parentId: frameAt({ x, y, ...size }, frames()),
					props: { attachmentId, title: (file.name || '').slice(0, 200), alt: '' }
				};
				toast.dismiss(toastId);
				await history.run([op]);
				selection.set([op.id!]);
			} catch (e) {
				toast.error(`Couldn't add the image: ${e instanceof Error ? e.message : String(e)}`, {
					id: toastId
				});
			}
			offset += 24;
		}
	}

	function onFilesPicked(e: Event & { currentTarget: HTMLInputElement }) {
		const files = [...(e.currentTarget.files ?? [])].filter((f) => f.type.startsWith('image/'));
		e.currentTarget.value = '';
		if (files.length) void addImages(files, usableCenter(), true);
	}

	// ---- editing ----

	function commitText(id: string, props: Record<string, unknown>, h?: number) {
		editingId = null;
		const item = store.items[id];
		if (!item) return;
		if (h || Object.keys(props).some((k) => props[k] !== item.props[k])) {
			const op: UpdateOp = { op: 'update', id, props };
			if (h) op.h = h;
			void history.run([op]);
		}
		// Finished with the keyboard (Esc / Enter): keep focus on the item.
		void tick().then(() => {
			if (document.activeElement === document.body) itemElement(id)?.focus({ preventScroll: true });
		});
	}

	function selectVersion(id: string, n: number) {
		void history.run([{ op: 'selectVersion', id, n }]);
	}

	function setColor(id: string, color: string) {
		void history.run([{ op: 'update', id, props: { color } }]);
	}

	function deleteSelection() {
		const n = selection.deleteSelected();
		if (n > 1)
			toast(`${n} items deleted`, {
				action: { label: 'Undo', onClick: () => void history.undo() }
			});
	}

	const failed = (what: string) => (e: unknown) =>
		void toast.error(`${what}: ${e instanceof Error ? e.message : String(e)}`);

	function duplicate() {
		selection.duplicate(conversationId).catch(failed("Couldn't duplicate"));
	}

	function zoomToItems(items: readonly BoardItem[]) {
		const b = contentBounds(items);
		if (b) animateCamera(() => viewport.zoomTo(b, { insets }));
	}

	// ---- right-click menu ----

	const menuItems = $derived((menu?.ids ?? []).map((id) => store.items[id]).filter(Boolean));

	function openMenu(anchor: BoardMenuTarget['anchor'], p: { x: number; y: number }, ids: string[]) {
		// Ctrl+click on a Mac also started a drag, and a long press a pan.
		selection.cancel();
		panning = null;
		arrowDraft = null;
		menu = { anchor, at: viewport.toWorld(p.x, p.y), ids };
		menuOpen = true;
	}

	function oncontextmenu(e: MouseEvent) {
		const target = targetOf(e);
		// Islands, and text being edited, keep the browser's own menu.
		if (target.closest('[data-canvas-ignore]') || isTypingTarget(target)) return;
		e.preventDefault();
		const el = target.closest<HTMLElement>('[data-item-id]');
		const id = el?.dataset.itemId;
		if (!readOnly) {
			if (!id) selection.clear();
			else if (!selection.has(id)) selection.set([id]);
		}
		const ids = readOnly ? (id ? [id] : []) : selection.items.map((i) => i.id);
		const { clientX: x, clientY: y } = e;
		// A keyboard-opened menu may have no cursor position: fall back to the item.
		const keyboard = el && x === 0 && y === 0;
		openMenu(
			keyboard ? el : { getBoundingClientRect: () => DOMRect.fromRect({ x, y }) },
			local(e),
			ids
		);
	}

	/** Menus only close on a left click outside; a right-click elsewhere closes this one too. */
	function onwindowcontextmenu(e: MouseEvent) {
		const t = e.target;
		if (!menuOpen || !(t instanceof Element) || root?.contains(t)) return;
		e.preventDefault();
		if (!t.closest('[data-slot^="dropdown-menu"]')) menuOpen = false;
	}

	function onmenuaction(action: BoardMenuAction) {
		if (!menu) return;
		const items = menuItems;
		const [item] = items;
		switch (action.kind) {
			case 'add':
				return createAt(action.type, menu.at);
			case 'edit':
				return item && enter(item);
			case 'openTab': {
				const url =
					item?.type === 'html'
						? pageUrl(store.boardId, item)
						: item && imageSrc(conversationId, item.props);
				if (url) window.open(url, '_blank', 'noopener');
				return;
			}
			case 'downloadHtml':
				if (item)
					pageHtml(store.boardId, item)
						.then((html) => saveFile(new Blob([html], { type: 'text/html' }), itemLabel(item)))
						.catch(failed("Couldn't download the page"));
				return;
			case 'cut':
			case 'copy':
				// Raises the copy/cut event handled below, which can write the board's own format.
				menuCopy = true;
				document.execCommand(action.kind);
				menuCopy = false;
				return;
			case 'paste':
				return void pasteFromMenu(menu.at);
			case 'duplicate':
				return duplicate();
			case 'align':
				return selection.align(action.to);
			case 'order':
				return selection.order(action.to);
			case 'frame':
				editingId = selection.wrapInFrame();
				return;
			case 'exportImage':
				return void exportImage(items);
			case 'copyImage':
				return void exportImage(items, true);
			case 'selectAll':
				return selection.selectAll();
			case 'zoomFit':
				return fit();
			case 'zoomSelection':
				return zoomToItems(items);
			case 'delete':
				return deleteSelection();
		}
	}

	/** Saves (or copies) a picture of the items, or of the whole board when there are none. */
	async function exportImage(items: readonly BoardItem[], copy = false) {
		const single = items.length === 1 ? items[0] : null;
		const theme = mode.current === 'dark' ? 'dark' : 'light';
		const toastId = toast.loading(copy ? 'Copying as image…' : 'Exporting image…');
		try {
			const image =
				single?.type === 'image'
					? originalImage(conversationId, single)
					: renderImage(store.boardId, theme, items.length ? items.map((i) => i.id) : undefined);
			if (copy) await copyImage(image);
			else saveFile(await image, single ? itemLabel(single) : 'Canvas');
			toast.success(copy ? 'Image copied' : 'Image exported', { id: toastId });
		} catch (e) {
			const what = copy ? "Couldn't copy the image" : "Couldn't export the image";
			toast.error(`${what}: ${e instanceof Error ? e.message : String(e)}`, { id: toastId });
		}
	}

	// ---- pointer input ----

	const itemElement = (id: string) =>
		root?.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(id)}"]`) ?? null;

	/** What a mouse event is on: once a press captured the pointer, events only name the board. */
	const targetOf = (e: MouseEvent): Element =>
		(e.target === root && document.elementFromPoint(e.clientX, e.clientY)) || (e.target as Element);

	function local(e: { clientX: number; clientY: number }) {
		const r = root!.getBoundingClientRect();
		return { x: e.clientX - r.left, y: e.clientY - r.top };
	}

	function onpointerdown(e: PointerEvent) {
		const target = e.target as Element;
		if (target.closest('[data-canvas-ignore]')) return;
		const p = local(e);
		lastPointer = p;
		if (e.pointerType === 'touch') {
			pinch.down(e.pointerId, p.x, p.y);
			if (pinch.active) {
				selection.cancel();
				arrowDraft = null;
				panning = null;
				root!.setPointerCapture(e.pointerId);
				return;
			}
		}
		const id = target.closest<HTMLElement>('[data-item-id]')?.dataset.itemId ?? null;
		// An item in Interact mode keeps its own clicks (the page, its header menu).
		if (id && id === interactId) return;
		if (interactId) interactId = null;
		if (editingId) {
			if (id === editingId && target.closest('[contenteditable]')) return;
			(document.activeElement as HTMLElement | null)?.blur?.();
		}

		if (e.button === 2) return; // Opens the menu.

		const handleEl = target.closest<HTMLElement>('[data-handle-item]');
		const panMode =
			e.button === 1 ||
			spaceDown ||
			tool === 'hand' ||
			(readOnly && e.button === 0) ||
			(e.pointerType === 'touch' && !id && !handleEl && tool === 'select');
		if (panMode) {
			panning = { cx: e.clientX, cy: e.clientY, vx: viewport.x, vy: viewport.y };
			root!.setPointerCapture(e.pointerId);
			e.preventDefault();
			return;
		}
		if (e.button !== 0) return;
		const w = viewport.toWorld(p.x, p.y);
		if (tool === 'note' || tool === 'text' || tool === 'frame' || tool === 'html') {
			e.preventDefault();
			createAt(tool, w);
			return;
		}
		if (tool === 'arrow') {
			arrowDraft = { from: w, to: w };
			root!.setPointerCapture(e.pointerId);
			e.preventDefault();
			return;
		}
		if (handleEl) {
			const itemId = handleEl.dataset.handleItem!;
			if (handleEl.dataset.handle)
				selection.pressHandle(itemId, handleEl.dataset.handle as never, p.x, p.y);
			else selection.pressEndpoint(itemId, Number(handleEl.dataset.endpoint), p.x, p.y);
			root!.setPointerCapture(e.pointerId);
			e.preventDefault();
			return;
		}
		if (id) {
			selection.pressItem(id, p.x, p.y, e.shiftKey);
			root!.setPointerCapture(e.pointerId);
			return;
		}
		selection.pressEmpty(p.x, p.y, e.shiftKey);
		// Take focus from the composer etc., so board shortcuts work after clicking the board.
		root!.focus({ preventScroll: true });
		root!.setPointerCapture(e.pointerId);
		e.preventDefault();
	}

	function onpointermove(e: PointerEvent) {
		const p = local(e);
		lastPointer = p;
		if (e.pointerType === 'touch' && pinch.move(e.pointerId, p.x, p.y, viewport)) return;
		if (panning) {
			viewport.x = panning.vx + (e.clientX - panning.cx);
			viewport.y = panning.vy + (e.clientY - panning.cy);
			return;
		}
		if (arrowDraft) {
			arrowDraft.to = viewport.toWorld(p.x, p.y);
			return;
		}
		if (selection.active)
			selection.move(p.x, p.y, { snap: !(e.ctrlKey || e.metaKey), keepAspect: e.shiftKey });
	}

	function onpointerup(e: PointerEvent) {
		if (e.pointerType === 'touch') pinch.up(e.pointerId);
		if (panning) panning = null;
		if (arrowDraft) finishArrow();
		if (selection.active) selection.end();
	}

	function onpointercancel(e: PointerEvent) {
		if (e.pointerType === 'touch') pinch.up(e.pointerId);
		panning = null;
		arrowDraft = null;
		selection.cancel();
	}

	function ondblclick(e: MouseEvent) {
		if (readOnly) return;
		const target = targetOf(e);
		if (target.closest('[data-canvas-ignore]') || tool !== 'select') return;
		const id = target.closest<HTMLElement>('[data-item-id]')?.dataset.itemId;
		const it = id ? store.items[id] : undefined;
		if (!it) {
			const p = local(e);
			createAt('note', viewport.toWorld(p.x, p.y));
			return;
		}
		enter(it);
	}

	/** Enter / double-click: edit text, or interact with an HTML page. */
	function enter(it: BoardItem) {
		selection.set([it.id]);
		if (it.type === 'html') interactId = it.id;
		else if (it.type === 'note' || it.type === 'text' || it.type === 'frame') editingId = it.id;
	}

	function onwheel(e: WheelEvent) {
		if ((e.target as Element).closest('[data-canvas-ignore]')) return;
		e.preventDefault();
		menuOpen = false; // It would stay behind while the board moves.
		const p = local(e);
		if (e.ctrlKey || e.metaKey) {
			viewport.zoomAt(p.x, p.y, wheelZoomFactor(e));
			return;
		}
		const k = e.deltaMode === 1 ? 16 : 1;
		if (e.shiftKey && !e.deltaX) viewport.panBy(-e.deltaY * k, 0);
		else viewport.panBy(-e.deltaX * k, -e.deltaY * k);
	}

	// ---- keyboard ----

	/** Whether a key event is the board's: focus on the board (or nowhere), not in a text field. */
	function ownsKey(e: KeyboardEvent): boolean {
		if (e.defaultPrevented || isTypingTarget(e.target)) return false;
		const t = e.target;
		return t === document.body || (t instanceof Node && !!root?.contains(t));
	}

	function onkeydown(e: KeyboardEvent) {
		if (!ownsKey(e)) return;
		const t = e.target instanceof Element ? e.target : null;
		const onButton = !!t?.closest('[data-canvas-ignore]') || t?.tagName === 'BUTTON';
		if (e.key === ' ' && !onButton) {
			e.preventDefault();
			spaceDown = true;
			return;
		}
		if (e.key === 'Tab' && t?.matches('[data-item-id]')) {
			if (tabWithin(t as HTMLElement, e.shiftKey)) e.preventDefault();
			return;
		}
		const cmd = commandFor(e);
		if (!cmd) return;
		if (onButton && (cmd.kind === 'enter' || cmd.kind === 'nudge' || cmd.kind === 'delete')) return;
		run(cmd, e);
	}

	function run(cmd: CanvasCommand, e: KeyboardEvent) {
		if (readOnly && !cmd.kind.startsWith('zoom')) return;
		switch (cmd.kind) {
			case 'tool':
				setTool(cmd.tool);
				return;
			case 'undo':
				e.preventDefault();
				void history.undo();
				return;
			case 'redo':
				e.preventDefault();
				void history.redo();
				return;
			case 'selectAll':
				e.preventDefault();
				selection.selectAll();
				return;
			case 'duplicate':
				e.preventDefault();
				duplicate();
				return;
			case 'delete':
				if (selection.items.length === 0) return;
				e.preventDefault();
				deleteSelection();
				return;
			case 'escape':
				if (selection.active || arrowDraft) {
					selection.cancel();
					arrowDraft = null;
				} else if (interactId) interactId = null;
				else if (tool !== 'select') tool = 'select';
				else selection.clear();
				return;
			case 'enter':
				if (!selection.single) return;
				e.preventDefault();
				enter(selection.single);
				return;
			case 'nudge':
				if (selection.items.length === 0) return;
				e.preventDefault();
				selection.nudge(cmd.dx, cmd.dy);
				return;
			case 'zoomIn':
				e.preventDefault();
				zoomTo(viewport.z * 1.25);
				return;
			case 'zoomOut':
				e.preventDefault();
				zoomTo(viewport.z / 1.25);
				return;
			case 'zoomReset':
				e.preventDefault();
				zoomTo(1);
				return;
			case 'zoomFit':
				e.preventDefault();
				fit();
				return;
			case 'zoomSelection':
				if (selection.items.length === 0) return;
				e.preventDefault();
				zoomToItems(selection.items);
				return;
			case 'order':
				if (selection.items.length === 0) return;
				e.preventDefault();
				selection.order(cmd.to);
				return;
		}
	}

	function onkeyup(e: KeyboardEvent) {
		if (e.key === ' ') spaceDown = false;
	}

	/** Tab between items in reading order; false at either end (focus leaves the board). */
	function tabWithin(from: HTMLElement, back: boolean): boolean {
		const order = readingOrder(store.list);
		const i = order.findIndex((it) => it.id === from.dataset.itemId);
		const next = order[i + (back ? -1 : 1)];
		if (i < 0 || !next) return false;
		focusId = next.id;
		void tick().then(() => itemElement(next.id)?.focus());
		return true;
	}

	function onfocusitem(id: string, el: HTMLElement) {
		focusId = id;
		if (!el.matches(':focus-visible') || selection.active) return;
		if (!readOnly && !selection.has(id)) selection.set([id]);
		// Bring a keyboard-focused item into view.
		const it = store.items[id];
		if (!it) return;
		const v = viewport.visible;
		const inView =
			it.x >= v.x && it.y >= v.y && it.x + it.w <= v.x + v.w && it.y + it.h <= v.y + v.h;
		if (!inView) animateCamera(() => viewport.centerOn(it.x + it.w / 2, it.y + it.h / 2, insets));
	}

	// ---- copy, paste & drop ----

	/** Set while the menu raises a copy/cut event itself (focus is in the menu then). */
	let menuCopy = false;

	/** Copy or cut (on the window: with nothing focused the event goes to <body>). */
	function oncopy(e: ClipboardEvent) {
		if (readOnly || !e.clipboardData || selection.items.length === 0) return;
		if (!menuCopy) {
			const t = e.target;
			const ours = t === document.body || (t instanceof Node && !!root?.contains(t));
			// Text selected on the page is what the user means to copy.
			if (!ours || isTypingTarget(t) || !(getSelection()?.isCollapsed ?? true)) return;
		}
		e.preventDefault();
		// Frames are copied, and cut, with their contents.
		const items = withContents(selection.items, store.list);
		writeItems(e.clipboardData, {
			boardId: store.boardId,
			conversationId,
			items: items.map((i) => $state.snapshot(i) as BoardItem)
		});
		if (e.type !== 'cut') return;
		selection.set(items.map((i) => i.id));
		deleteSelection();
	}

	/** Adds copied items centred on `at`. */
	async function pasteItems(copied: CopiedItems, at: { x: number; y: number }) {
		const b = boundsOf(copied.items)!;
		try {
			const { ops, ids } = await copyOps(copied, {
				conversationId,
				dx: at.x - b.x - b.w / 2,
				dy: at.y - b.y - b.h / 2,
				parentOf: (it, x, y) => frameAt({ x, y, w: it.w, h: it.h }, frames())
			});
			if (await history.run(ops)) selection.set(ids.values());
		} catch (e) {
			failed("Couldn't paste")(e);
		}
	}

	function pasteText(text: string, at: { x: number; y: number }) {
		const op = textNoteOp(text, at, noteCount());
		op.parentId = frameAt({ x: op.x, y: op.y, w: op.w!, h: op.h! }, frames());
		void history.run([op]);
		selection.set([op.id!]);
	}

	/** The menu's Paste: there is no paste event, so it reads the clipboard (the browser may ask). */
	async function pasteFromMenu(at: { x: number; y: number }) {
		const images: File[] = [];
		let text = '';
		try {
			for (const item of await navigator.clipboard.read()) {
				const type = item.types.find((t) => t.startsWith('image/'));
				if (type) images.push(new File([await item.getType(type)], '', { type }));
				else if (item.types.includes('text/plain'))
					text += await (await item.getType('text/plain')).text();
			}
		} catch {
			// Not allowed, or not a secure context: this tab's own copies still work.
			const copied = lastCopied();
			if (copied) void pasteItems(copied, at);
			else toast(`Can't read the clipboard here. Press ${MOD}V to paste.`);
			return;
		}
		const copied = lastCopied(text);
		if (images.length) void addImages(images, at);
		else if (copied) void pasteItems(copied, at);
		else if (text.trim()) pasteText(text, at);
		else toast('Nothing to paste');
	}

	function placeAt(): { x: number; y: number } {
		if (lastPointer && lastPointer.x > insets.left && lastPointer.y > insets.top)
			return viewport.toWorld(lastPointer.x, lastPointer.y);
		return usableCenter();
	}

	// View only: pasted and dropped files are left to ChatView, which attaches them to the message.
	function onpaste(e: ClipboardEvent) {
		if (readOnly || isTypingTarget(e.target)) return;
		const copied = readItems(e.clipboardData);
		if (copied) {
			e.preventDefault();
			e.stopPropagation();
			void pasteItems(copied, placeAt());
			return;
		}
		const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
		const text = e.clipboardData?.getData('text/plain') ?? '';
		if (files.length === 0 && !text.trim()) return;
		e.preventDefault();
		e.stopPropagation();
		const at = placeAt();
		if (files.length) {
			void addImages(files, at);
			return;
		}
		pasteText(text, at);
	}

	/** Paste with nothing focused (the target is <body>, which ChatView doesn't see). */
	function onwindowpaste(e: ClipboardEvent) {
		if (e.target === document.body) onpaste(e);
	}

	const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');

	function ondragover(e: DragEvent) {
		if (readOnly || !hasFiles(e)) return;
		e.preventDefault();
		e.stopPropagation();
		if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
	}

	function ondrop(e: DragEvent) {
		if (readOnly) return;
		const files = [...(e.dataTransfer?.files ?? [])].filter((f) => f.type.startsWith('image/'));
		if (files.length === 0) return; // Other files: ChatView attaches them to the message.
		e.preventDefault();
		e.stopPropagation();
		const p = local(e);
		void addImages(files, viewport.toWorld(p.x, p.y));
	}
</script>

<svelte:window
	{onkeydown}
	{onkeyup}
	onpaste={onwindowpaste}
	{oncopy}
	oncut={oncopy}
	oncontextmenu={onwindowcontextmenu}
	onblur={() => {
		spaceDown = false;
	}}
/>

<div
	bind:this={root}
	bind:clientWidth={viewport.width}
	bind:clientHeight={viewport.height}
	class="canvas-board absolute inset-0 isolate touch-none overflow-hidden bg-background outline-none select-none"
	style:cursor
	style:background-size="{gridSize}px {gridSize}px"
	style:background-position="{viewport.x}px {viewport.y}px"
	role="application"
	aria-roledescription="canvas"
	aria-label="Board"
	tabindex="-1"
	{onpointerdown}
	{onpointermove}
	{onpointerup}
	{onpointercancel}
	{ondblclick}
	{oncontextmenu}
	{onpaste}
	{ondragover}
	{ondrop}
>
	{#if !readOnly}
		<Toolbar {tool} onselect={setTool} onimage={() => fileInput?.click()} />
	{/if}

	<div
		class="absolute top-0 left-0 z-0 origin-top-left {animating && !lowMemory
			? 'motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-out'
			: ''}"
		style:transform="translate({viewport.x}px, {viewport.y}px) scale({viewport.z})"
		style:visibility={cameraReady ? 'visible' : 'hidden'}
	>
		{#each mounted as item (item.id)}
			<BoardItemView
				{item}
				rank={ranks.get(item.id) ?? 0}
				boardId={store.boardId}
				{conversationId}
				tabbable={item.id === tabEntry}
				{readOnly}
				editing={editingId === item.id}
				interacting={interactId === item.id}
				live={liveHtml.has(item.id)}
				picture={distance && (viewport.z < 0.35 ? 'small' : 'large')}
				imageWidth={distance ? IMAGE_WIDTHS[distance] : undefined}
				fresh={store.fresh.has(item.id)}
				flash={flashIds.has(item.id)}
				oncommit={commitText}
				onversion={selectVersion}
				{onfocusitem}
				onhover={(id) => (hoverHtml = id)}
			/>
		{/each}
	</div>

	{#if !animating}
		<SelectionOverlay
			{viewport}
			selected={selection.items}
			showHandles={!editingId && !interactId}
			marquee={selection.marquee}
			guides={selection.guides}
			draft={arrowDraft}
		/>
	{/if}

	{#if contextItem && !animating}
		<ContextToolbar
			item={contextItem}
			{viewport}
			interacting={interactId === contextItem.id}
			oncolor={(c) => setColor(contextItem.id, c)}
			oninteract={(on) => (interactId = on ? contextItem.id : null)}
			onversion={(n) => selectVersion(contextItem.id, n)}
			onmenu={(button) => {
				const r = button.getBoundingClientRect();
				openMenu(button, local({ clientX: r.x, clientY: r.y }), [contextItem.id]);
			}}
			ondelete={deleteSelection}
		/>
	{/if}

	<!-- Moves left of ChatView's chat drawer while it is open beside the board. -->
	<div
		class="absolute top-0 transition-[right] duration-200"
		style:right="{sideDrawer ? DRAWER_W : 0}px"
	>
		<ViewControls
			zoom={viewport.z}
			{readOnly}
			canUndo={history.canUndo}
			canRedo={history.canRedo}
			onundo={() => void history.undo()}
			onredo={() => void history.redo()}
			onzoom={zoomTo}
			onfit={() => fit()}
			onexport={store.list.length ? () => void exportImage([]) : null}
		/>
	</div>

	<!-- Beside the composer (48rem, centred) where both fit, above it otherwise. -->
	{#if viewport.width >= 900 && !session.drawerOpen}
		<Minimap
			items={store.list}
			{viewport}
			class={viewport.width >= 1140 ? 'bottom-3' : ''}
			style={viewport.width >= 1140 ? undefined : `bottom: ${session.bottomChrome + 12}px`}
		/>
	{/if}

	<BoardMenu
		bind:open={menuOpen}
		anchor={menu?.anchor ?? null}
		items={menuItems}
		boardEmpty={store.list.length === 0}
		{readOnly}
		onaction={onmenuaction}
	/>

	<input
		bind:this={fileInput}
		type="file"
		accept="image/*"
		multiple
		class="hidden"
		tabindex="-1"
		aria-hidden="true"
		onchange={onFilesPicked}
	/>
</div>

<style>
	.canvas-board {
		background-image: radial-gradient(
			color-mix(in oklch, var(--foreground) 14%, transparent) 1.1px,
			transparent 1.2px
		);
		/* Sticky-note colours: ≥4.5:1 text contrast in both themes. */
		--note-yellow: oklch(0.95 0.09 95);
		--note-yellow-fg: oklch(0.38 0.07 80);
		--note-pink: oklch(0.92 0.06 0);
		--note-pink-fg: oklch(0.4 0.1 10);
		--note-green: oklch(0.93 0.07 150);
		--note-green-fg: oklch(0.38 0.08 150);
		--note-blue: oklch(0.92 0.05 245);
		--note-blue-fg: oklch(0.4 0.1 255);
		--note-purple: oklch(0.92 0.06 300);
		--note-purple-fg: oklch(0.4 0.12 300);
		--note-gray: oklch(0.93 0.005 60);
		--note-gray-fg: oklch(0.35 0.01 60);
	}
	:global(.dark) .canvas-board {
		--note-yellow: oklch(0.42 0.07 90);
		--note-yellow-fg: oklch(0.95 0.05 95);
		--note-pink: oklch(0.4 0.08 0);
		--note-pink-fg: oklch(0.94 0.04 0);
		--note-green: oklch(0.4 0.07 150);
		--note-green-fg: oklch(0.94 0.05 150);
		--note-blue: oklch(0.4 0.07 250);
		--note-blue-fg: oklch(0.94 0.03 250);
		--note-purple: oklch(0.4 0.08 300);
		--note-purple-fg: oklch(0.94 0.04 300);
		--note-gray: oklch(0.36 0.005 60);
		--note-gray-fg: oklch(0.93 0.004 60);
	}
</style>
