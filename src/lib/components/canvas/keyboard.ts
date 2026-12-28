// Canvas keyboard shortcuts: which key does what, and when the canvas must keep its hands off
// (typing in an input, a contenteditable, the composer, or a menu/dialog).

/** The command key as menus and tooltips show it. */
export const MOD =
	typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';

export type Tool = 'select' | 'hand' | 'note' | 'text' | 'frame' | 'arrow' | 'image' | 'html';

export const TOOL_KEYS: Record<string, Tool> = {
	v: 'select',
	h: 'hand',
	n: 'note',
	t: 'text',
	f: 'frame',
	a: 'arrow'
};

/** True when a key event belongs to something the user is typing in, or to an open overlay. */
export function isTypingTarget(target: EventTarget | null): boolean {
	if (!(target instanceof Element)) return false;
	if (target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])'))
		return true;
	return !!target.closest('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]');
}

export type CanvasCommand =
	| { kind: 'tool'; tool: Tool }
	| { kind: 'undo' }
	| { kind: 'redo' }
	| { kind: 'selectAll' }
	| { kind: 'duplicate' }
	| { kind: 'delete' }
	| { kind: 'escape' }
	| { kind: 'enter' }
	| { kind: 'nudge'; dx: number; dy: number }
	| { kind: 'zoomIn' }
	| { kind: 'zoomOut' }
	| { kind: 'zoomReset' }
	| { kind: 'zoomFit' }
	| { kind: 'zoomSelection' }
	| { kind: 'order'; to: 'front' | 'back' };

/** Maps a keydown to a canvas command (null: not ours). Call only for non-typing targets. */
export function commandFor(e: KeyboardEvent): CanvasCommand | null {
	const mod = e.metaKey || e.ctrlKey;
	const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
	// Before the modifiers: many layouts type brackets with AltGr (Ctrl+Alt) or Option.
	if ((key === ']' || key === '[') && !e.metaKey && (!e.ctrlKey || e.altKey))
		return { kind: 'order', to: key === ']' ? 'front' : 'back' };
	if (mod && !e.altKey) {
		if (key === 'z') return e.shiftKey ? { kind: 'redo' } : { kind: 'undo' };
		if (key === 'y') return { kind: 'redo' };
		if (key === 'a') return { kind: 'selectAll' };
		if (key === 'd') return { kind: 'duplicate' };
		if (key === '=' || key === '+') return { kind: 'zoomIn' };
		if (key === '-') return { kind: 'zoomOut' };
		if (key === '0') return { kind: 'zoomReset' };
		return null;
	}
	if (e.altKey) return null;
	switch (key) {
		case 'Delete':
		case 'Backspace':
			return { kind: 'delete' };
		case 'Escape':
			return { kind: 'escape' };
		case 'Enter':
			return { kind: 'enter' };
		case 'ArrowLeft':
		case 'ArrowRight':
		case 'ArrowUp':
		case 'ArrowDown': {
			const step = e.shiftKey ? 10 : 1;
			const dx = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0;
			const dy = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0;
			return { kind: 'nudge', dx, dy };
		}
		case '!':
			return { kind: 'zoomFit' };
	}
	if (e.shiftKey && key === '1') return { kind: 'zoomFit' };
	// Shift+2 types a different character on every layout.
	if (e.shiftKey && e.code === 'Digit2') return { kind: 'zoomSelection' };
	if (!e.shiftKey && TOOL_KEYS[key]) return { kind: 'tool', tool: TOOL_KEYS[key] };
	return null;
}
