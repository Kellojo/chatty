import type { Component } from 'svelte';
import ArrowLeft from '@lucide/svelte/icons/arrow-left';
import ArrowRight from '@lucide/svelte/icons/arrow-right';
import Bell from '@lucide/svelte/icons/bell';
import Bookmark from '@lucide/svelte/icons/bookmark';
import Check from '@lucide/svelte/icons/check';
import ChevronDown from '@lucide/svelte/icons/chevron-down';
import ChevronLeft from '@lucide/svelte/icons/chevron-left';
import ChevronRight from '@lucide/svelte/icons/chevron-right';
import ChevronUp from '@lucide/svelte/icons/chevron-up';
import Circle from '@lucide/svelte/icons/circle';
import Copy from '@lucide/svelte/icons/copy';
import Download from '@lucide/svelte/icons/download';
import Heart from '@lucide/svelte/icons/heart';
import Info from '@lucide/svelte/icons/info';
import Minus from '@lucide/svelte/icons/minus';
import Pause from '@lucide/svelte/icons/pause';
import Pencil from '@lucide/svelte/icons/pencil';
import Play from '@lucide/svelte/icons/play';
import Plus from '@lucide/svelte/icons/plus';
import RefreshCw from '@lucide/svelte/icons/refresh-cw';
import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
import Search from '@lucide/svelte/icons/search';
import Send from '@lucide/svelte/icons/send';
import Settings from '@lucide/svelte/icons/settings';
import Share2 from '@lucide/svelte/icons/share-2';
import Shuffle from '@lucide/svelte/icons/shuffle';
import Sparkles from '@lucide/svelte/icons/sparkles';
import Star from '@lucide/svelte/icons/star';
import ThumbsDown from '@lucide/svelte/icons/thumbs-down';
import ThumbsUp from '@lucide/svelte/icons/thumbs-up';
import Trash from '@lucide/svelte/icons/trash';
import Volume2 from '@lucide/svelte/icons/volume-2';
import X from '@lucide/svelte/icons/x';

/**
 * The icons an IconButton can show, by lucide name (plus a few common
 * aliases). Curated and imported one by one to keep the bundle small; an
 * unknown name falls back to a plain circle.
 *
 * TODO: replace with the shared OpenUI `Icon` set once it exists.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const ICONS: Record<string, Component<any>> = {
	'arrow-left': ArrowLeft,
	'arrow-right': ArrowRight,
	bell: Bell,
	bookmark: Bookmark,
	check: Check,
	'chevron-down': ChevronDown,
	'chevron-left': ChevronLeft,
	'chevron-right': ChevronRight,
	'chevron-up': ChevronUp,
	copy: Copy,
	download: Download,
	heart: Heart,
	info: Info,
	minus: Minus,
	pause: Pause,
	pencil: Pencil,
	edit: Pencil,
	play: Play,
	plus: Plus,
	'refresh-cw': RefreshCw,
	refresh: RefreshCw,
	'rotate-ccw': RotateCcw,
	undo: RotateCcw,
	search: Search,
	send: Send,
	settings: Settings,
	'share-2': Share2,
	share: Share2,
	shuffle: Shuffle,
	sparkles: Sparkles,
	star: Star,
	'thumbs-down': ThumbsDown,
	'thumbs-up': ThumbsUp,
	trash: Trash,
	'trash-2': Trash,
	'volume-2': Volume2,
	volume: Volume2,
	x: X,
	close: X
};

/** The icon for a model-written name: `"Thumbs Up"`, `"thumbs_up"` and `"thumbs-up"` alike. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function iconFor(name: unknown): Component<any> {
	if (typeof name !== 'string') return Circle;
	const key = name
		.trim()
		.replace(/([a-z])([A-Z])/g, '$1-$2')
		.replace(/[\s_]+/g, '-')
		.toLowerCase();
	return ICONS[key] ?? Circle;
}
