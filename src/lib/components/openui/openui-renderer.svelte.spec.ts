import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import OpenUIRenderer from './openui-renderer.svelte';
import { createRawSnippet } from 'svelte';

const PROGRAM = `root = Col([card, rows, reset])
$price = 20
$qty = 2
card = Card([slider, total], "Order")
slider = Slider($price, 0, 100, 1, "Price")
total = Stat("Total", $price * $qty)
rows = Row(@Each(@Range(0, $qty + 1), "i", Badge("Row " + i)))
reset = Button("More", @Set($qty, $qty + 1))`;

function slider(container: HTMLElement): HTMLInputElement {
	const input = container.querySelector<HTMLInputElement>('input[type="range"]');
	if (!input) throw new Error('no slider');
	return input;
}

const fallback = createRawSnippet(() => ({ render: () => '<pre>fallback block</pre>' }));

describe('OpenUIRenderer', () => {
	it('renders a program and binds a $variable to a Slider', async () => {
		const screen = render(OpenUIRenderer, { source: PROGRAM });
		await expect.element(screen.getByText('Order')).toBeInTheDocument();
		await expect.element(screen.getByText('40')).toBeInTheDocument(); // 20 × 2
		expect(slider(screen.container).value).toBe('20');

		const input = slider(screen.container);
		input.value = '35';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		await expect.element(screen.getByText('70')).toBeInTheDocument(); // 35 × 2
	});

	it('repeats a template with @Each over a library function', async () => {
		const screen = render(OpenUIRenderer, { source: PROGRAM });
		await expect.element(screen.getByText('Row 2')).toBeInTheDocument();
		expect(screen.container.textContent).not.toContain('Row 3');
	});

	it('runs @Set when a Button is clicked', async () => {
		const screen = render(OpenUIRenderer, { source: PROGRAM });
		await screen.getByRole('button', { name: 'More' }).click();
		await expect.element(screen.getByText('Row 3')).toBeInTheDocument();
		await expect.element(screen.getByText('60')).toBeInTheDocument(); // 20 × 3
	});

	it('sends a bare Button’s label as the user’s reply', async () => {
		const onAssistantMessage = vi.fn();
		const screen = render(OpenUIRenderer, {
			source: 'root = Col([Button("Tell me more")])',
			onAssistantMessage
		});
		await screen.getByRole('button', { name: 'Tell me more' }).click();
		expect(onAssistantMessage).toHaveBeenCalledWith('Tell me more');
	});

	it('never shows half a round trip at its full price', async () => {
		const screen = render(OpenUIRenderer, {
			source: `root = Col([Flights([{legs: [{from: "BER", to: "LIS"}, {from: "LIS"}], price: "€99"}, {legs: [{from: "BER", to: "LIS"}], price: 120}])])`
		});
		await expect.element(screen.getByText('120')).toBeInTheDocument();
		await expect.element(screen.getByText(/^1 option couldn’t be shown/)).toBeInTheDocument();
		expect(screen.container.textContent).not.toContain('€99');
	});

	it('says flights it cannot read are broken, not that there are none', async () => {
		const screen = render(OpenUIRenderer, { source: 'root = Col([Flights([{price: "€10"}])])' });
		await expect.element(screen.getByText('Could not render flights')).toBeInTheDocument();
		expect(screen.container.textContent).not.toContain('No flights found');
	});

	it('renders what has streamed so far', async () => {
		const screen = render(OpenUIRenderer, {
			source: 'root = Col([title, body])\ntitle = Title("Hello")\nbody = Text("Wor',
			streaming: true
		});
		await expect.element(screen.getByText('Hello')).toBeInTheDocument();
		// Inputs wait for the program to finish.
		expect(screen.container.textContent).not.toContain('Could not render');
	});

	it('shows a loading card before anything renders', async () => {
		const screen = render(OpenUIRenderer, { source: 'root = Col([', streaming: true });
		await expect.element(screen.getByText('Building UI…')).toBeInTheDocument();
	});

	it('keeps the loading card while an unknown component streams in', async () => {
		const screen = render(OpenUIRenderer, {
			source: 'root = Col([Sparkline("no',
			streaming: true
		});
		await expect.element(screen.getByText('Building UI…')).toBeInTheDocument();
		expect(screen.container.querySelector('[data-openui-error]')).toBeNull();
		expect(screen.container.querySelector('[data-openui-issues]')).toBeNull();
	});

	it('keeps the loading card while prose streams in', async () => {
		const screen = render(OpenUIRenderer, { source: 'Here is some', streaming: true });
		await expect.element(screen.getByText('Building UI…')).toBeInTheDocument();
		expect(screen.container.querySelector('[data-openui-error]')).toBeNull();
	});

	it('explains a program that renders nothing, with its source', async () => {
		const screen = render(OpenUIRenderer, { source: 'root = Foo(1)' });
		await expect
			.element(screen.getByText('Could not render this part of the reply'))
			.toBeInTheDocument();
		await expect
			.element(screen.getByText('Foo isn’t a component this chat can show.'))
			.toBeInTheDocument();
		await expect.element(screen.getByText('Show details')).toBeInTheDocument();
		expect(screen.container.querySelector('[data-openui-source]')?.textContent).toBe(
			'root = Foo(1)'
		);
		expect(screen.container.textContent).not.toContain('raw data');
		expect(screen.container.textContent).not.toContain('widget couldn’t read');
	});

	it('shows text that is not a program as an error without a fallback', async () => {
		const screen = render(OpenUIRenderer, { source: 'this is not openui-lang' });
		await expect
			.element(screen.getByText('Could not render this part of the reply'))
			.toBeInTheDocument();
	});

	it('says what failed first in a collapsed warning row', async () => {
		const screen = render(OpenUIRenderer, {
			source: 'root = Col([Text("Kept"), Sparkline("nope"), Foo(1), Bar(2), Stat()])'
		});
		await expect.element(screen.getByText('Kept', { exact: true })).toBeInTheDocument();
		await expect
			.element(screen.getByText('Sparkline isn’t available · 3 more problems'))
			.toBeInTheDocument();
		const details = screen.container.querySelector<HTMLDetailsElement>('[data-openui-issues]');
		expect(details?.open).toBe(false);
		const items = [...(details?.querySelectorAll('[data-openui-issue-text]') ?? [])].map(
			(el) => el.textContent
		);
		expect(items).toEqual([
			'Sparkline isn’t a component this chat can show.',
			'Foo isn’t a component this chat can show.',
			'Bar isn’t a component this chat can show.',
			'Stat is missing its label and value.'
		]);
	});

	it('names a single failing part on its own', async () => {
		const screen = render(OpenUIRenderer, {
			source: 'root = Col([Text("Kept"), Sparkles("nope")])'
		});
		await expect.element(screen.getByText('Sparkles isn’t available')).toBeInTheDocument();
	});

	it('counts a part with a wrong value once, not also for what went missing', async () => {
		const screen = render(OpenUIRenderer, {
			source: 'root = Col([Text("Kept"), worse])\nworse = Slider("not a number")'
		});
		await expect
			.element(screen.getByText('Wrong kind of value in Slider', { exact: true }))
			.toBeInTheDocument();
		const details = screen.container.querySelector<HTMLDetailsElement>('[data-openui-issues]')!;
		const items = [...details.querySelectorAll('[data-openui-issue-text]')].map(
			(el) => el.textContent
		);
		expect(items).toEqual(['Slider expects its value to be a number, but got text.']);
	});

	it('shows a bare text child as Text', async () => {
		const screen = render(OpenUIRenderer, {
			source: 'root = Col([Text("Typed"), "Bare", Card(["In a card"])])'
		});
		const bare = screen.getByText('Bare', { exact: true });
		await expect.element(bare).toBeInTheDocument();
		const typed = screen.getByText('Typed', { exact: true }).element();
		expect(bare.element().tagName).toBe(typed.tagName);
		expect(bare.element().className).toBe(typed.className);
		// Inside a card it takes the card's body size, as Text does.
		const inCard = screen.getByText('In a card', { exact: true }).element();
		expect(inCard.closest('[data-openui-card]')).not.toBeNull();
		expect(inCard.className).toBe(typed.className);
	});

	it('points each issue at its line and offers the full source', async () => {
		const source = [
			'root = Col([Text("Kept"), spark,',
			'  Stat()])',
			'spark = Sparkline("nope")'
		].join('\n');
		const screen = render(OpenUIRenderer, { source });
		await expect.element(screen.getByText('Kept', { exact: true })).toBeInTheDocument();
		const details = screen.container.querySelector<HTMLDetailsElement>('[data-openui-issues]')!;
		const lines = [...details.querySelectorAll('[data-openui-issue-line]')].map(
			(el) => el.textContent
		);
		expect(lines).toEqual(['spark = Sparkline("nope")', 'Stat()])']);
		const toggle = details.querySelector<HTMLDetailsElement>('[data-openui-source]')!;
		expect(toggle.querySelector('summary')?.textContent?.trim()).toBe('Show source');
		expect(toggle.querySelector('pre')?.textContent).toBe(source);
	});

	it('shows a quiet hint above the fallback when the fence isn’t a program', async () => {
		const screen = render(OpenUIRenderer, { source: 'not a program', fallback });
		await expect.element(screen.getByText('fallback block')).toBeInTheDocument();
		await expect
			.element(screen.getByText('Couldn’t display this as UI — showing the source'))
			.toBeInTheDocument();
		expect(screen.container.querySelector('[data-openui-error]')).toBeNull();
	});

	it('shows no hint while a fence is still streaming', async () => {
		const screen = render(OpenUIRenderer, {
			source: 'not a program',
			streaming: true,
			fallback
		});
		await expect.element(screen.getByText('Building UI…')).toBeInTheDocument();
		expect(screen.container.querySelector('[data-openui-fallback]')).toBeNull();
	});
	it('lists every issue on the card when nothing renders', async () => {
		const source = 'root = Col([foo, Bar(2)])\nfoo = Foo(1)';
		const screen = render(OpenUIRenderer, { source });
		const card = screen.container.querySelector<HTMLElement>('[data-openui-error]')!;
		await expect.element(card).toBeInTheDocument();
		expect(card.querySelector('[data-widget-error-reason]')?.textContent?.trim()).toBe(
			'Foo isn’t a component this chat can show. And 1 more.'
		);
		const items = [...card.querySelectorAll('[data-openui-issue-text]')].map(
			(el) => el.textContent
		);
		expect(items).toEqual([
			'Foo isn’t a component this chat can show.',
			'Bar isn’t a component this chat can show.'
		]);
		const lines = [...card.querySelectorAll('[data-openui-issue-line]')].map(
			(el) => el.textContent
		);
		expect(lines).toEqual(['foo = Foo(1)', 'root = Col([foo, Bar(2)])']);
	});

	it('reports a widget’s unreadable data on its own card only, with the reason', async () => {
		const screen = render(OpenUIRenderer, {
			source: 'root = Col([Text("Kept"), Links([1, 2], "Sources")])'
		});
		await expect.element(screen.getByText('Could not render sources')).toBeInTheDocument();
		expect(screen.container.querySelector('[data-widget-error-reason]')?.textContent).toBe(
			'Links expects each of its urls to be text, but got a number.'
		);
		expect(screen.container.querySelector('[data-openui-issues]')).toBeNull();
	});

	it('names the problem count in the warning row’s accessible name', async () => {
		const screen = render(OpenUIRenderer, {
			source: 'root = Col([Text("Kept"), Sparkline("nope"), Foo(1)])'
		});
		const summary = screen.container.querySelector<HTMLElement>('[data-openui-issues] summary');
		await expect.element(summary).toBeInTheDocument();
		expect(summary?.getAttribute('aria-label')).toBe(
			'2 problems: Sparkline isn’t available and 1 more'
		);
	});

	it('goes from the loading card to the content as the program finishes', async () => {
		const screen = render(OpenUIRenderer, { source: 'root = Col([', streaming: true });
		await expect.element(screen.getByText('Building UI…')).toBeInTheDocument();

		// A declared default that streams in a digit at a time follows the program.
		const partial = PROGRAM.slice(0, PROGRAM.indexOf('$price = 20') + '$price = 2'.length);
		await screen.rerender({ source: partial, streaming: true });
		await screen.rerender({ source: PROGRAM, streaming: true });
		await expect.element(screen.getByText('Order')).toBeInTheDocument();
		expect(slider(screen.container).value).toBe('20');
		expect(slider(screen.container).disabled).toBe(true);

		await screen.rerender({ source: PROGRAM, streaming: false });
		expect(screen.container.querySelector('[data-openui-error]')).toBeNull();
		expect(screen.container.querySelector('[data-openui-issues]')).toBeNull();
		await expect.element(screen.getByText('40')).toBeInTheDocument();
		await expect.poll(() => slider(screen.container).disabled).toBe(false);

		// What the user changed stays when the program is read again.
		const input = slider(screen.container);
		input.value = '35';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		await expect.element(screen.getByText('70')).toBeInTheDocument();
		await screen.rerender({ source: `${PROGRAM}\n`, streaming: false });
		await expect.element(screen.getByText('70')).toBeInTheDocument();
		expect(slider(screen.container).value).toBe('35');
		expect(screen.container.querySelector('[data-openui-error]')).toBeNull();
	});

	it('resets a $variable to its declared default with @Reset', async () => {
		const source = `root = Col([slider, agree, total, reset])
$price = 20
slider = Slider($price, 0, 100, 1, "Price")
agree = Checkbox($agree, "Agree")
total = Stat("Total", $price * 2)
reset = Button("Reset", @Reset($price, $agree))`;
		const screen = render(OpenUIRenderer, { source });
		await expect.element(screen.getByText('40')).toBeInTheDocument();

		const input = slider(screen.container);
		input.value = '35';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		await expect.element(screen.getByText('70')).toBeInTheDocument();
		const checkbox = screen.getByRole('checkbox', { name: 'Agree' });
		await checkbox.click();
		await expect.element(checkbox).toBeChecked();

		await screen.getByRole('button', { name: 'Reset' }).click();
		await expect.element(screen.getByText('40')).toBeInTheDocument();
		expect(slider(screen.container).value).toBe('20');
		// $agree has no declared default: Reset leaves it rather than writing null.
		await expect.element(checkbox).toBeChecked();
	});

	it('says so when a Button’s action fails, and stops there', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const onAssistantMessage = vi.fn(() => {
			throw new Error('send failed');
		});
		const source = `root = Col([total, go])
$qty = 1
total = Stat("Qty", $qty)
go = Button("Go", Action([@ToAssistant("hi"), @Set($qty, 5)]))`;
		const screen = render(OpenUIRenderer, { source, onAssistantMessage });
		await expect.element(screen.getByText('Qty')).toBeInTheDocument();
		expect(screen.container.querySelector('[data-openui-action-error]')).toBeNull();

		await screen.getByRole('button', { name: 'Go' }).click();
		const note = screen.getByRole('note').filter({ hasText: 'That action couldn’t run' });
		await expect.element(note).toBeInTheDocument();
		expect(note.element().closest('[aria-live="polite"]')).not.toBeNull();
		expect(onAssistantMessage).toHaveBeenCalledWith('hi');
		expect(warn).toHaveBeenCalledWith(expect.stringContaining('“Go”'), expect.any(Error));
		// The step after the failing one didn't run.
		expect(screen.container.querySelector('[data-openui-stat]')?.textContent).toContain('1');
		expect(screen.container.textContent).not.toContain('5');

		await screen.getByRole('button', { name: 'Dismiss' }).click();
		await expect.element(note).not.toBeInTheDocument();
		warn.mockRestore();
	});

	it('clears the failure note on its own after a while', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		try {
			const screen = render(OpenUIRenderer, {
				source: 'root = Col([Button("Ask")])',
				onAssistantMessage: () => {
					throw new Error('send failed');
				}
			});
			(screen.getByRole('button', { name: 'Ask' }).element() as HTMLElement).click();
			await vi.waitFor(() =>
				expect(screen.container.querySelector('[data-openui-action-error]')).not.toBeNull()
			);
			vi.advanceTimersByTime(6000);
			await vi.waitFor(() =>
				expect(screen.container.querySelector('[data-openui-action-error]')).toBeNull()
			);
		} finally {
			vi.useRealTimers();
			warn.mockRestore();
		}
	});
});
