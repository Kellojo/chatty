// A static picture of (part of) a board, for canvas_screenshot and image export: the items laid out as plain HTML
// (notes, text, images, frames, arrows, and HTML pages in sandboxed iframes) that a headless
// browser screenshots. It follows the editor's look closely enough to judge layout and pages;
// it is not the editor itself. Pure: the caller supplies page sources and image URLs.

import { HTML_TITLE_BAR, type BoardItem } from '$lib/boards/items.js';
import { FRAME_LABEL_SPACE } from '$lib/boards/geometry.js';

export type RenderTheme = 'light' | 'dark';

/** The longest side of a board picture: larger boards are scaled down to fit. */
export const MAX_BOARD_SIDE = 1600;
const PADDING = 24;

const NOTE_COLORS: Record<RenderTheme, Record<string, [string, string]>> = {
	light: {
		yellow: ['oklch(0.95 0.09 95)', 'oklch(0.38 0.07 80)'],
		pink: ['oklch(0.92 0.06 0)', 'oklch(0.4 0.1 10)'],
		green: ['oklch(0.93 0.07 150)', 'oklch(0.38 0.08 150)'],
		blue: ['oklch(0.92 0.05 245)', 'oklch(0.4 0.1 255)'],
		purple: ['oklch(0.92 0.06 300)', 'oklch(0.4 0.12 300)'],
		gray: ['oklch(0.93 0.005 60)', 'oklch(0.35 0.01 60)']
	},
	dark: {
		yellow: ['oklch(0.42 0.07 90)', 'oklch(0.95 0.05 95)'],
		pink: ['oklch(0.4 0.08 0)', 'oklch(0.94 0.04 0)'],
		green: ['oklch(0.4 0.07 150)', 'oklch(0.94 0.05 150)'],
		blue: ['oklch(0.4 0.07 250)', 'oklch(0.94 0.03 250)'],
		purple: ['oklch(0.4 0.08 300)', 'oklch(0.94 0.04 300)'],
		gray: ['oklch(0.36 0.005 60)', 'oklch(0.93 0.004 60)']
	}
};

const THEME = {
	light: { bg: '#f7f7f5', fg: '#1c1c1a', muted: '#6b6b66', border: '#dcdcd6', card: '#ffffff80' },
	dark: { bg: '#1b1b1a', fg: '#eeeeea', muted: '#a3a39c', border: '#3a3a37', card: '#26262480' }
};

const TEXT_SIZES: Record<string, string> = {
	s: 'font-size:16px;font-weight:500',
	m: 'font-size:20px;font-weight:600',
	l: 'font-size:28px;font-weight:700;letter-spacing:-0.02em',
	xl: 'font-size:40px;font-weight:700;letter-spacing:-0.025em'
};

const escapeHtml = (s: string) =>
	s.replace(
		/[&<>"']/g,
		(c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!
	);

const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback);

/**
 * The items a picture shows: the whole board, or the given items, frames with everything inside
 * them (nested frames too). Null when one of `targets` doesn't exist.
 */
export function itemsToRender(
	items: readonly BoardItem[],
	targets?: readonly string[]
): BoardItem[] | null {
	if (!targets) return [...items];
	const inside = new Set(targets);
	if (items.filter((i) => inside.has(i.id)).length !== inside.size) return null;
	// Children may come before their frame in the list: repeat until nothing new joins.
	for (let grew = true; grew;) {
		grew = false;
		for (const item of items) {
			if (item.parentId && inside.has(item.parentId) && !inside.has(item.id)) {
				inside.add(item.id);
				grew = true;
			}
		}
	}
	return items.filter((i) => inside.has(i.id));
}

/** Board-space bounds of the items, with room for frame titles and arrow points. */
export function renderBounds(items: readonly BoardItem[]) {
	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	const add = (x: number, y: number) => {
		minX = Math.min(minX, x);
		minY = Math.min(minY, y);
		maxX = Math.max(maxX, x);
		maxY = Math.max(maxY, y);
	};
	for (const item of items) {
		if (item.type === 'arrow') {
			for (const [px, py] of arrowPoints(item)) add(item.x + px, item.y + py);
			continue;
		}
		add(item.x, item.y - (item.type === 'frame' ? FRAME_LABEL_SPACE : 0));
		add(item.x + item.w, item.y + item.h);
	}
	if (!Number.isFinite(minX)) return { x: 0, y: 0, w: 400, h: 300 };
	return {
		x: minX - PADDING,
		y: minY - PADDING,
		w: maxX - minX + PADDING * 2,
		h: maxY - minY + PADDING * 2
	};
}

function arrowPoints(item: BoardItem): Array<[number, number]> {
	const points = item.props.points;
	return Array.isArray(points) && points.length >= 2
		? (points as Array<[number, number]>)
		: [
				[0, 0],
				[item.w, 0]
			];
}

function itemHtml(
	item: BoardItem,
	theme: RenderTheme,
	pages: ReadonlyMap<string, string>,
	images: ReadonlyMap<string, string>
): string {
	const t = THEME[theme];
	const box = `position:absolute;left:${item.x}px;top:${item.y}px;width:${item.w}px;height:${item.h}px`;
	switch (item.type) {
		case 'note': {
			const [bg, fg] =
				NOTE_COLORS[theme][str(item.props.color, 'yellow')] ?? NOTE_COLORS[theme].yellow;
			return `<div style="${box};background:${bg};color:${fg};border-radius:4px 4px 14px 4px;padding:14px 14px 24px;font-size:14.5px;line-height:1.4;white-space:pre-wrap;overflow-wrap:break-word;overflow:hidden;box-shadow:0 6px 14px -6px #0004">${escapeHtml(str(item.props.text))}</div>`;
		}
		case 'text':
			return `<div style="${box};color:${t.fg};line-height:1.2;white-space:pre-wrap;overflow-wrap:break-word;${TEXT_SIZES[str(item.props.size)] ?? TEXT_SIZES.l}">${escapeHtml(str(item.props.text))}</div>`;
		case 'frame':
			return (
				`<div style="${box};border:1px solid ${t.border};border-radius:14px;background:${t.card}"></div>` +
				`<div style="position:absolute;left:${item.x + 2}px;top:${item.y - 28}px;max-width:${item.w}px;font-size:13px;font-weight:600;color:${t.muted};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(str(item.props.title, 'Frame'))}</div>`
			);
		case 'image': {
			const src = images.get(item.id);
			const inner = src
				? `<img src="${escapeHtml(src)}" alt="" style="display:block;width:100%;height:100%;object-fit:cover">`
				: `<div style="display:grid;place-items:center;height:100%;color:${t.muted};font-size:13px">${escapeHtml(str(item.props.title) || 'image')}</div>`;
			return `<div style="${box};border-radius:8px;overflow:hidden;background:${t.border}">${inner}</div>`;
		}
		case 'html': {
			const page = pages.get(item.id);
			const inner =
				page !== undefined
					? `<iframe sandbox="allow-scripts" srcdoc="${escapeHtml(page)}" style="display:block;flex:1;min-height:0;width:100%;border:0;background:#fff"></iframe>`
					: '';
			return (
				`<div style="${box};box-sizing:border-box;display:flex;flex-direction:column;border-radius:10px;overflow:hidden;border:1px solid ${t.border};background:#fff">` +
				`<div style="box-sizing:border-box;flex:none;height:${HTML_TITLE_BAR}px;padding:0 10px;border-bottom:1px solid ${t.border};background:${t.bg};line-height:${HTML_TITLE_BAR - 1}px;font-size:12px;color:${t.muted};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(str(item.props.title, 'Untitled page'))}</div>` +
				`${inner}</div>`
			);
		}
		case 'arrow': {
			const pts = arrowPoints(item);
			const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ');
			const [x2, y2] = pts[pts.length - 1];
			const [x1, y1] = pts[pts.length - 2];
			const angle = Math.atan2(y2 - y1, x2 - x1);
			const head = [angle - 0.45, angle + 0.45]
				.map((a) => `${x2 - 11 * Math.cos(a)} ${y2 - 11 * Math.sin(a)}`)
				.join(` L${x2} ${y2} L`);
			const label = str(item.props.label);
			// Halfway along the middle segment.
			const mid = Math.floor((pts.length - 1) / 2);
			const lx = (pts[mid][0] + pts[mid + 1][0]) / 2;
			const ly = (pts[mid][1] + pts[mid + 1][1]) / 2;
			return (
				`<svg style="position:absolute;left:${item.x}px;top:${item.y}px;overflow:visible" width="1" height="1">` +
				`<path d="${d}" fill="none" stroke="${t.muted}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>` +
				`<path d="M${head}" fill="none" stroke="${t.muted}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>` +
				(label
					? `<text x="${lx}" y="${ly - 8}" text-anchor="middle" font-size="13" fill="${t.muted}">${escapeHtml(label)}</text>`
					: '') +
				'</svg>'
			);
		}
	}
}

export interface BoardRender {
	html: string;
	/** The viewport to screenshot, in CSS pixels (already scaled). */
	width: number;
	height: number;
	scale: number;
}

/**
 * The document for a screenshot of `items`: frames below everything else, the rest by z, offset
 * so the bounds start at the origin and scaled down to fit `maxSide` (default MAX_BOARD_SIDE).
 */
export function boardRenderDocument(
	items: readonly BoardItem[],
	opts: {
		theme: RenderTheme;
		/** HTML items' documents, by item id. */
		pages: ReadonlyMap<string, string>;
		/** Image items' sources (data: URLs), by item id. */
		images: ReadonlyMap<string, string>;
		maxSide?: number;
	}
): BoardRender {
	const bounds = renderBounds(items);
	const scale = Math.min(1, (opts.maxSide ?? MAX_BOARD_SIDE) / Math.max(bounds.w, bounds.h));
	const ordered = [...items].sort(
		(a, b) => Number(b.type === 'frame') - Number(a.type === 'frame') || a.z - b.z
	);
	const t = THEME[opts.theme];
	const body = ordered.map((i) => itemHtml(i, opts.theme, opts.pages, opts.images)).join('\n');
	const html =
		`<!doctype html><html style="color-scheme:${opts.theme}"><head><meta charset="utf-8">` +
		`<style>*{box-sizing:border-box}html,body{margin:0;background:${t.bg};font-family:system-ui,-apple-system,'Segoe UI',sans-serif}</style></head>` +
		`<body><div style="position:relative;width:${bounds.w}px;height:${bounds.h}px;transform:scale(${scale});transform-origin:0 0">` +
		`<div style="position:absolute;left:${-bounds.x}px;top:${-bounds.y}px">${body}</div></div></body></html>`;
	return {
		html,
		width: Math.max(1, Math.ceil(bounds.w * scale)),
		height: Math.max(1, Math.ceil(bounds.h * scale)),
		scale
	};
}
