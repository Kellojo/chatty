/** How far from the screen's sides iOS starts its back / forward swipe (px), with some margin. */
const EDGE = 30;
/** Keep their touches: controls need their taps, and the chat drawer its scrolling. */
const KEEPS_TOUCH = 'aside, button, a, input, textarea, select, [role="button"], [contenteditable]';

/**
 * Stops iOS from going back or forward when a swipe starts at the screen's edge, so panning the
 * canvas there doesn't leave it. Cancelling the touch start is the only way to; pointer events
 * (what the canvas pans with) still fire.
 */
export function blockEdgeSwipe(root: HTMLElement): () => void {
	const onStart = (event: TouchEvent) => {
		const x = event.touches[0]?.clientX;
		if (x === undefined || !event.cancelable) return;
		if (x > EDGE && x < window.innerWidth - EDGE) return;
		if (event.target instanceof Element && event.target.closest(KEEPS_TOUCH)) return;
		event.preventDefault();
	};
	root.addEventListener('touchstart', onStart, { passive: false });
	return () => root.removeEventListener('touchstart', onStart);
}
