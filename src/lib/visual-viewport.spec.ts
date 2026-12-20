import { afterEach, describe, expect, it, vi } from 'vitest';
import { trackVisualViewport } from './visual-viewport';

function setup(clientHeight: number) {
	const listeners: Record<string, () => void> = {};
	const vv = {
		height: clientHeight,
		offsetTop: 0,
		addEventListener: (type: string, fn: () => void) => (listeners[type] = fn),
		removeEventListener: vi.fn()
	};
	const props = new Map<string, string>();
	const root = {
		clientHeight,
		dataset: {} as Record<string, string>,
		style: {
			setProperty: (k: string, v: string) => props.set(k, v),
			removeProperty: (k: string) => props.delete(k)
		}
	};
	const scrollTo = vi.fn();
	vi.stubGlobal('window', { visualViewport: vv, scrollY: 40, scrollTo });
	vi.stubGlobal('requestAnimationFrame', (fn: () => void) => (fn(), 0));
	vi.stubGlobal('cancelAnimationFrame', () => {});
	const stop = trackVisualViewport(root as unknown as HTMLElement);
	return { vv, root, props, scrollTo, stop, fire: (type: string) => listeners[type]() };
}

afterEach(() => vi.unstubAllGlobals());

describe('trackVisualViewport', () => {
	it('publishes the visible area while the keyboard is up and clears it after', () => {
		const t = setup(800);
		expect(t.props.size).toBe(0);

		t.vv.height = 450;
		t.vv.offsetTop = 30;
		t.fire('resize');
		expect(t.props.get('--app-height')).toBe('450px');
		expect(t.props.get('--app-offset')).toBe('30px');
		expect('keyboard' in t.root.dataset).toBe(true);
		expect(t.scrollTo).toHaveBeenCalledWith(0, 0);

		t.vv.height = 800;
		t.fire('resize');
		expect(t.props.size).toBe(0);
		expect('keyboard' in t.root.dataset).toBe(false);
		t.stop();
	});

	it('ignores small changes from browser toolbars', () => {
		const t = setup(800);
		t.vv.height = 740;
		t.fire('resize');
		expect(t.props.size).toBe(0);
		t.stop();
	});
});
