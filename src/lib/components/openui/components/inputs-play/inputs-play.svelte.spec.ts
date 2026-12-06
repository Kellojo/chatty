import { afterEach, describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import type { Store } from '@openuidev/lang-core';
import TestHost from './test-host.svelte';
import '../../../../../routes/layout.css';

/** Renders a program whose root is one of this group's components; returns its store too. */
function show(source: string, options: { streaming?: boolean } = {}) {
	let store!: Store;
	const onMessage = vi.fn();
	const screen = render(TestHost, {
		source,
		streaming: options.streaming ?? false,
		onMessage,
		onStore: (s: Store) => (store = s)
	});
	return { screen, store, onMessage };
}

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe('IconButton', () => {
	it('runs its action on click, named by its label', async () => {
		const { screen, store } = show(`root = IconButton("plus", @Set($n, $n + 1), "Add one")
$n = 0`);
		const button = screen.getByRole('button', { name: 'Add one' });
		await button.click();
		await button.click();
		expect(store.get('$n')).toBe(2);
		await expect.element(button).toHaveAttribute('title', 'Add one');
		expect(button.element().querySelector('svg.lucide-plus')).not.toBeNull();
	});

	it('is disabled while streaming', async () => {
		const { screen } = show('root = IconButton("heart", @ToAssistant("hi"), "Like")', {
			streaming: true
		});
		await expect.element(screen.getByRole('button', { name: 'Like' })).toBeDisabled();
	});

	it('sends its label without an action, like a Button', async () => {
		const { screen, onMessage } = show('root = IconButton("heart", null, "Love it")');
		const button = screen.getByRole('button', { name: 'Love it' });
		await expect.element(button).toHaveAttribute('title', 'Love it');
		await button.click();
		expect(onMessage).toHaveBeenCalledExactlyOnceWith('Love it');
	});

	it('falls back to a plain icon for an unknown name', async () => {
		const { screen } = show('root = IconButton("no-such-icon", @ToAssistant("x"), "Mystery")');
		const button = screen.getByRole('button', { name: 'Mystery' });
		await expect.element(button).toBeEnabled();
		expect(button.element().querySelector('svg')).not.toBeNull();
	});
});

describe('Pressable', () => {
	it('runs its action by click, Enter and Space, and marks the selected tile', async () => {
		const { screen, store } = show(`root = Pressable([Text("Pro plan")], @Set($n, $n + 1), true)
$n = 0`);
		const tile = screen.getByRole('button', { name: 'Pro plan' });
		await expect.element(tile).toHaveAttribute('aria-pressed', 'true');
		await tile.click();
		(tile.element() as HTMLElement).focus();
		await userEvent.keyboard('{Enter}');
		await userEvent.keyboard(' ');
		expect(store.get('$n')).toBe(3);
	});

	it('sends nothing while streaming', async () => {
		const { screen, onMessage } = show('root = Pressable([Text("Tile")], @ToAssistant("go"))', {
			streaming: true
		});
		const tile = screen.getByRole('button', { name: 'Tile' });
		await expect.element(tile).toHaveAttribute('aria-disabled', 'true');
		(tile.element() as HTMLElement).click();
		expect(onMessage).not.toHaveBeenCalled();
	});

	it('is not a button without an action', async () => {
		const { screen } = show('root = Pressable([Text("Plain")])');
		await expect.element(screen.getByText('Plain')).toBeInTheDocument();
		expect(screen.container.querySelector('[role=button]')).toBeNull();
	});
});

describe('TextArea', () => {
	it('two-way binds its $variable', async () => {
		const { screen, store } = show(`root = TextArea($notes, "Notes", "Write…", 4)
$notes = "first"`);
		const box = screen.getByRole('textbox', { name: 'Notes' });
		await expect.element(box).toHaveValue('first');
		await box.fill('second line');
		expect(store.get('$notes')).toBe('second line');
		store.set('$notes', 'from the program');
		await expect.element(box).toHaveValue('from the program');
		await expect.element(box).toHaveAttribute('rows', '4');
	});

	it('is disabled while streaming and clamps rows', async () => {
		const { screen } = show('root = TextArea($t, null, "Say something", 99)', { streaming: true });
		const box = screen.getByRole('textbox', { name: 'Say something' });
		await expect.element(box).toBeDisabled();
		await expect.element(box).toHaveAttribute('rows', '20');
	});
});

describe('SegmentedControl', () => {
	const source = `root = SegmentedControl($range, [{value: "d", label: "Day"}, "Week", {value: "m", label: "Month"}], false, "Range")
$range = "Week"`;

	it('checks the bound option and sets it on click', async () => {
		const { screen, store } = show(source);
		const group = screen.getByRole('radiogroup', { name: 'Range' });
		await expect.element(group.getByRole('radio', { name: 'Week' })).toBeChecked();
		await group.getByRole('radio', { name: 'Month' }).click();
		expect(store.get('$range')).toBe('m');
		await expect.element(group.getByRole('radio', { name: 'Month' })).toBeChecked();
		await expect.element(group.getByRole('radio', { name: 'Week' })).not.toBeChecked();
	});

	it('moves with the arrow keys, wrapping around, with one tab stop', async () => {
		const { screen, store } = show(source);
		const week = screen.getByRole('radio', { name: 'Week' });
		expect(screen.container.querySelectorAll('[role=radio][tabindex="0"]')).toHaveLength(1);
		(week.element() as HTMLElement).focus();
		await userEvent.keyboard('{ArrowRight}');
		expect(store.get('$range')).toBe('m');
		await userEvent.keyboard('{ArrowRight}');
		expect(store.get('$range')).toBe('d');
		await expect.element(screen.getByRole('radio', { name: 'Day' })).toHaveFocus();
		await userEvent.keyboard('{End}');
		expect(store.get('$range')).toBe('m');
	});

	it('is disabled while streaming', async () => {
		const { screen } = show(source, { streaming: true });
		await expect.element(screen.getByRole('radio', { name: 'Day' })).toBeDisabled();
	});
});

describe('RadioGroup', () => {
	it.each(['list', 'pills', 'cards'])('binds its value as %s', async (variant) => {
		const { screen, store } =
			show(`root = RadioGroup($size, ["S", {value: "M", label: "Medium", description: "Most popular"}, "L"], "Size", "${variant}")
$size = ""`);
		const group = screen.getByRole('radiogroup', { name: 'Size' });
		await expect.element(group).toHaveAttribute('data-variant', variant);
		// None checked: the first option is the tab stop.
		await expect
			.element(group.getByRole('radio', { name: 'S', exact: true }))
			.toHaveAttribute('tabindex', '0');
		await group.getByRole('radio', { name: /Medium/ }).click();
		expect(store.get('$size')).toBe('M');
		await userEvent.keyboard('{ArrowDown}');
		expect(store.get('$size')).toBe('L');
		await userEvent.keyboard('{Home}');
		expect(store.get('$size')).toBe('S');
	});

	it('shows descriptions except as pills', async () => {
		const source = (v: string) =>
			`root = RadioGroup($x, [{value: "a", label: "A", description: "First one"}], "Pick", "${v}")`;
		const cards = show(source('cards'));
		await expect.element(cards.screen.getByText('First one')).toBeVisible();
		const pills = show(source('pills'));
		await expect
			.element(pills.screen.getByRole('radio', { name: 'A', exact: true }))
			.toBeInTheDocument();
		expect(pills.screen.container.textContent).not.toContain('First one');
	});
});

describe('DatePicker', () => {
	it('binds an ISO date and refuses one out of range', async () => {
		const { screen, store } = show(`root = DatePicker($d, "Check-in", "2026-12-01", "2026-12-31")
$d = "2026-12-18"`);
		const input = screen.getByLabelText('Check-in');
		await expect.element(input).toHaveValue('2026-12-18');
		await expect.element(input).toHaveAttribute('min', '2026-12-01');
		await input.fill('2026-12-24');
		expect(store.get('$d')).toBe('2026-12-24');
		await input.fill('2027-01-05');
		expect(store.get('$d')).toBe('2026-12-24');
		await expect.element(screen.getByRole('alert')).toHaveTextContent(/or earlier/);
		await expect.element(input).toHaveAttribute('aria-invalid', 'true');
	});

	it('ignores a value that is no date and is disabled while streaming', async () => {
		const { screen } = show('root = DatePicker("next friday", "When")', { streaming: true });
		const input = screen.getByLabelText('When');
		await expect.element(input).toHaveValue('');
		await expect.element(input).toBeDisabled();
	});
});

describe('Form', () => {
	const source = `root = Form([Input($name, "Name", "Name"), Button("Other", @Set($other, true))], @ToAssistant("Hello " + $name), "Send")
$name = ""
$other = false`;

	it('runs its action from the submit button with the values interpolated', async () => {
		const { screen, onMessage, store } = show(source);
		await screen.getByRole('textbox', { name: 'Name' }).fill('Ada');
		await screen.getByRole('button', { name: 'Send' }).click();
		expect(onMessage).toHaveBeenCalledExactlyOnceWith('Hello Ada');
		// Another Button inside runs only its own action.
		const other = screen.getByRole('button', { name: 'Other' });
		await expect.element(other).toHaveAttribute('type', 'button');
		await other.click();
		expect(store.get('$other')).toBe(true);
		expect(onMessage).toHaveBeenCalledTimes(1);
	});

	it('submits on Enter in a one-line field', async () => {
		const { screen, onMessage } = show(source);
		await screen.getByRole('textbox', { name: 'Name' }).fill('Grace');
		await userEvent.keyboard('{Enter}');
		expect(onMessage).toHaveBeenCalledExactlyOnceWith('Hello Grace');
	});

	it('sends nothing while streaming', async () => {
		const { screen, onMessage } = show(source, { streaming: true });
		await expect.element(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
		(screen.container.querySelector('form') as HTMLFormElement).requestSubmit();
		expect(onMessage).not.toHaveBeenCalled();
	});

	it('has no submit button without an action', async () => {
		const { screen } = show('root = Form([Text("Just a group")])');
		await expect.element(screen.getByText('Just a group')).toBeInTheDocument();
		expect(screen.container.querySelector('button')).toBeNull();
	});
});

describe('Timer', () => {
	it('counts the bound seconds down, pauses, resumes and resets', async () => {
		vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
		const { screen, store } = show(`root = Timer($left, "Tea")
$left = 65`);
		const timer = screen.getByRole('timer', { name: 'Tea' });
		await expect.element(timer).toHaveTextContent('1:05');
		await screen.getByRole('button', { name: 'Start' }).click();
		vi.advanceTimersByTime(3000);
		expect(store.get('$left')).toBe(62);
		await expect.element(timer).toHaveTextContent('1:02');

		await screen.getByRole('button', { name: 'Pause' }).click();
		vi.advanceTimersByTime(5000);
		expect(store.get('$left')).toBe(62);
		await expect.element(screen.getByText('Paused at 1 minute 2 seconds')).toBeInTheDocument();

		await screen.getByRole('button', { name: 'Resume' }).click();
		vi.advanceTimersByTime(62_000);
		expect(store.get('$left')).toBe(0);
		await expect.element(timer).toHaveAttribute('data-state', 'done');
		await expect.element(screen.getByRole('button', { name: 'Start' })).toBeDisabled();

		await screen.getByRole('button', { name: 'Reset' }).click();
		expect(store.get('$left')).toBe(65);
	});

	it('starts over from seconds set from outside while idle or paused', async () => {
		vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
		const { screen, store } = show(`root = Timer($left, "Plank")
$left = 45`);
		const timer = screen.getByRole('timer', { name: 'Plank' });
		const bar = () => timer.element().querySelector<HTMLElement>('[aria-hidden] > div')!;
		expect(bar().style.width).toBe('0%');
		await screen.getByRole('button', { name: 'Start' }).click();
		vi.advanceTimersByTime(5000);
		await screen.getByRole('button', { name: 'Pause' }).click();
		expect(store.get('$left')).toBe(40);

		store.set('$left', 60);
		await expect.element(timer).toHaveTextContent('1:00');
		await expect.element(screen.getByRole('button', { name: 'Start' })).toBeEnabled();
		await expect.element(screen.getByRole('button', { name: 'Reset' })).toBeDisabled();
		expect(bar().style.width).toBe('0%');

		await screen.getByRole('button', { name: 'Start' }).click();
		vi.advanceTimersByTime(30_000);
		await expect.poll(() => bar().style.width).toBe('50%');
		await screen.getByRole('button', { name: 'Reset' }).click();
		expect(store.get('$left')).toBe(60);
	});

	it('announces whole minutes, not every second', async () => {
		vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
		const { screen } = show('root = Timer($s)\n$s = 125');
		const live = screen.container.querySelector('[aria-live=polite]')!;
		await screen.getByRole('button', { name: 'Start' }).click();
		expect(live.textContent).toBe('Started, 2 minutes 5 seconds left');
		vi.advanceTimersByTime(3000);
		expect(live.textContent).toBe('Started, 2 minutes 5 seconds left');
		vi.advanceTimersByTime(2000);
		await expect.element(screen.getByText('2 minutes left')).toBeInTheDocument();
	});

	it('cannot start while streaming', async () => {
		const { screen } = show('root = Timer(30)', { streaming: true });
		await expect.element(screen.getByRole('button', { name: 'Start' })).toBeDisabled();
		await expect.element(screen.getByRole('timer', { name: 'Timer' })).toHaveTextContent('0:30');
	});
});

describe('Flashcard', () => {
	it('flips by click, Enter and Space, exposing only the side in view', async () => {
		const { screen } = show('root = Flashcard("la manzana", "the apple", "Fruit")');
		const card = screen.getByRole('button');
		await expect.element(card).toHaveAccessibleName(/la manzana/);
		await expect.element(card).toHaveAttribute('aria-pressed', 'false');
		await expect.element(screen.getByText('Fruit')).toBeVisible();
		const back = screen.container.querySelector('[data-face=back]')!;
		expect(back.getAttribute('aria-hidden')).toBe('true');

		await card.click();
		await expect.element(card).toHaveAttribute('aria-pressed', 'true');
		await expect.element(card).toHaveAccessibleName('the apple');
		await expect.element(screen.getByText('Tap to flip back')).toBeVisible();
		(card.element() as HTMLElement).focus();
		await userEvent.keyboard('{Enter}');
		await expect.element(card).toHaveAttribute('aria-pressed', 'false');
		await userEvent.keyboard(' ');
		await expect.element(card).toHaveAttribute('aria-pressed', 'true');
	});

	it('renders components on a face', async () => {
		const { screen } = show('root = Flashcard("Q", [Text("Answer"), Caption("details")])');
		await expect.element(screen.getByText('details', { exact: true })).toBeInTheDocument();
	});

	it('only turns in 3D without reduced motion', async () => {
		const { screen } = show('root = Flashcard("a", "b")');
		await expect.element(screen.getByRole('button')).toBeInTheDocument();
		const inner = screen.container.querySelector('.flashcard-inner')!;
		expect(inner.className).toContain('motion-reduce:transition-none');
		expect(inner.className).toContain(
			'motion-reduce:group-data-flipped/flashcard:[transform:none]'
		);
	});
});

describe('Celebration', () => {
	const confetti = () => document.querySelector('[data-openui-celebration]');
	// What a Button's @Set($won, true) does, written to the store directly.
	function celebrate(streaming = false) {
		return show(
			`root = Celebration($won)
$won = false`,
			{ streaming }
		);
	}

	it('bursts once when its condition turns true after the user acts, then clears', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		const { store } = celebrate();
		expect(confetti()).toBeNull();
		document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
		store.set('$won', true);
		await expect.poll(confetti).not.toBeNull();
		expect(confetti()!.parentElement).toBe(document.body);
		expect(confetti()!.querySelectorAll('i').length).toBeGreaterThan(20);
		vi.advanceTimersByTime(3000);
		await expect.poll(confetti).toBeNull();
	});

	it('fires on any truthy value, but not on "false"', async () => {
		const { store } = celebrate();
		document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
		store.set('$won', 'false');
		await new Promise((r) => setTimeout(r, 50));
		expect(confetti()).toBeNull();
		store.set('$won', 3);
		await expect.poll(confetti).not.toBeNull();
	});

	it('stays quiet when already true on load, while streaming, or with reduced motion', async () => {
		const loaded = show('root = Celebration(true)');
		document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
		await expect.element(loaded.screen.container).toBeInTheDocument();
		expect(confetti()).toBeNull();

		const streaming = celebrate(true);
		document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
		streaming.store.set('$won', true);
		await new Promise((r) => setTimeout(r, 50));
		expect(confetti()).toBeNull();

		const real = window.matchMedia.bind(window);
		vi.spyOn(window, 'matchMedia').mockImplementation((query) =>
			query.includes('reduced-motion')
				? ({ matches: true, media: query } as MediaQueryList)
				: real(query)
		);
		const reduced = celebrate();
		document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
		reduced.store.set('$won', true);
		await new Promise((r) => setTimeout(r, 50));
		expect(confetti()).toBeNull();
	});
});

// Keep the page clean between files: a stray burst would sit over other tests.
afterEach(() =>
	document.querySelectorAll('[data-openui-celebration]').forEach((el) => el.remove())
);
