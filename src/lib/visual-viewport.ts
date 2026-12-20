/**
 * iOS doesn't shrink the layout viewport when the on-screen keyboard opens: `100dvh` and
 * `position: fixed; bottom: 0` still reach behind the keyboard, so the composer ends up
 * under it. Only the visual viewport shrinks. While the keyboard is up this publishes the
 * visible area as CSS variables that the app shell sizes itself with:
 *
 * - `--app-height`: the visible height (unset while the keyboard is down, so CSS falls back
 *   to `100dvh` and Safari's collapsing toolbars keep working).
 * - `--app-offset`: how far iOS has panned the visual viewport down; fixed shells move with it.
 * - `data-keyboard` on <html>: lets bottom padding drop the home-indicator inset, which
 *   the keyboard covers anyway.
 */

/** Smaller differences are browser chrome (toolbars), not a keyboard. */
const KEYBOARD_MIN_PX = 120;

export function trackVisualViewport(root: HTMLElement = document.documentElement): () => void {
	const vv = window.visualViewport;
	if (!vv) return () => {};

	let frame = 0;
	function update() {
		frame = 0;
		const keyboard = root.clientHeight - vv!.height > KEYBOARD_MIN_PX;
		if (keyboard) {
			root.style.setProperty('--app-height', `${vv!.height}px`);
			root.style.setProperty('--app-offset', `${vv!.offsetTop}px`);
			root.dataset.keyboard = '';
			// iOS scrolls the document to reveal the focused field; the shell is already
			// sized to the visible area, so take that scroll back.
			if (window.scrollY !== 0) window.scrollTo(0, 0);
		} else {
			root.style.removeProperty('--app-height');
			root.style.removeProperty('--app-offset');
			delete root.dataset.keyboard;
		}
	}
	function schedule() {
		if (!frame) frame = requestAnimationFrame(update);
	}

	vv.addEventListener('resize', schedule);
	vv.addEventListener('scroll', schedule);
	update();
	return () => {
		vv.removeEventListener('resize', schedule);
		vv.removeEventListener('scroll', schedule);
		if (frame) cancelAnimationFrame(frame);
		root.style.removeProperty('--app-height');
		root.style.removeProperty('--app-offset');
		delete root.dataset.keyboard;
	};
}
