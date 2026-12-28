<script lang="ts">
	// Plain-text editing in place (notes, text, frame titles). Shows `text` while not editing;
	// while editing the DOM owns the text and `oncommit` gets the result, changed or not, on blur /
	// Enter / Esc: it ends the editing.
	import { tick } from 'svelte';

	let {
		text,
		editing,
		multiline = true,
		placeholder = '',
		class: className = '',
		oncommit
	}: {
		text: string;
		editing: boolean;
		/** Notes take Enter as a newline (Shift+Enter or Esc ends); others end on Enter. */
		multiline?: boolean;
		placeholder?: string;
		class?: string;
		oncommit: (text: string, el: HTMLElement) => void;
	} = $props();

	let el = $state<HTMLElement | null>(null);
	let committed = false;

	$effect(() => {
		if (!el || editing) return;
		// The element has no Svelte children: its text is ours to set (the user edits it in place).
		// eslint-disable-next-line svelte/no-dom-manipulating
		if (el.textContent !== text) el.textContent = text;
	});

	$effect(() => {
		if (!editing || !el) return;
		committed = false;
		const node = el;
		void tick().then(() => {
			node.focus({ preventScroll: true });
			const range = document.createRange();
			range.selectNodeContents(node);
			const sel = getSelection();
			sel?.removeAllRanges();
			sel?.addRange(range);
		});
	});

	function finish() {
		if (!el || committed) return;
		committed = true;
		const value = (el.innerText ?? el.textContent ?? '').replace(/\n$/, '');
		oncommit(multiline ? value.trimEnd() : value.replace(/\s*\n\s*/g, ' ').trim(), el);
	}

	function onkeydown(e: KeyboardEvent) {
		e.stopPropagation();
		if (
			e.key === 'Escape' ||
			(e.key === 'Enter' && (!multiline || e.shiftKey || e.metaKey || e.ctrlKey))
		) {
			e.preventDefault();
			el?.blur();
		}
	}
</script>

<div
	bind:this={el}
	class="outline-none {className} {editing ? 'cursor-text select-text' : ''}"
	contenteditable={editing ? 'plaintext-only' : 'false'}
	role={editing ? 'textbox' : undefined}
	aria-multiline={editing ? multiline : undefined}
	data-placeholder={placeholder}
	spellcheck={editing}
	onblur={() => editing && finish()}
	{onkeydown}
></div>

<style>
	div[data-placeholder]:empty::before {
		content: attr(data-placeholder);
		opacity: 0.5;
		pointer-events: none;
	}
</style>
