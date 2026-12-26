import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { userEvent } from 'vitest/browser';
import type { ElementNode } from '@openuidev/lang-core';
import Box from './box.svelte';
import Carousel from './carousel.svelte';
import Popover from './popover.svelte';
import Spacer from './spacer.svelte';
import Label from './label.svelte';
import Markdown from './markdown.svelte';
import Quote from './quote.svelte';
import Code from './code.svelte';
import MathFormula from './math.svelte';
import Icon from './icon.svelte';
import { ICON_NAMES } from '$lib/openui/defs/layout-text.js';
import { ICONS } from './icons.js';
import { iconName } from './icon-name.js';
import { codeFence, inertOpenUIFences } from './markdown-source.js';
import '../../../../../routes/layout.css';

const node = (typeName: string, props: Record<string, unknown> = {}): ElementNode => ({
	type: 'element',
	typeName,
	props,
	partial: false,
	hasDynamicProps: false
});
const text = (t: string) => node('Text', { text: t });

/** Mounts a component the way the renderer does: its props and its node. */
function mount(
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	Component: any,
	typeName: string,
	props: Record<string, unknown>,
	width = 600
) {
	const screen = render(Component, { props: { props, node: node(typeName, props) } });
	screen.container.style.width = `${width}px`;
	return screen;
}

describe('Box', () => {
	it('lays out a row with gap, padding, a token background and radius', async () => {
		const screen = mount(Box, 'Box', {
			children: [text('One'), text('Two')],
			direction: 'row',
			gap: 2,
			padding: 4,
			background: 'muted',
			radius: 'lg',
			border: true
		});
		await expect.element(screen.getByText('Two')).toBeInTheDocument();
		const box = screen.container.querySelector<HTMLElement>('[data-openui-box]')!;
		const style = getComputedStyle(box);
		expect(style.flexDirection).toBe('row');
		expect(style.columnGap).toBe('8px');
		expect(style.paddingTop).toBe('16px');
		expect(style.borderTopWidth).toBe('1px');
		expect(style.borderTopLeftRadius).not.toBe('0px');
		expect(style.backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
	});

	it('picks readable text on a raw background and ignores unsafe CSS', async () => {
		const screen = mount(Box, 'Box', { children: [text('Dark')], background: '#111111' });
		await expect.element(screen.getByText('Dark')).toBeInTheDocument();
		const box = screen.container.querySelector<HTMLElement>('[data-openui-box]')!;
		expect(getComputedStyle(box).color).toBe('rgb(255, 255, 255)');

		// Saturated blue gets white (dark text there is ~3:1), and nested Text follows the fill.
		const blue = mount(Box, 'Box', { children: [text('Blue')], background: '#1d4ed8' });
		await expect.element(blue.getByText('Blue')).toBeInTheDocument();
		expect(getComputedStyle(blue.getByText('Blue').element()).color).toBe('rgb(255, 255, 255)');
		const yellow = mount(Box, 'Box', { children: [text('Yellow')], background: '#facc15' });
		await expect.element(yellow.getByText('Yellow')).toBeInTheDocument();
		expect(getComputedStyle(yellow.getByText('Yellow').element()).color).toBe('rgb(13, 13, 13)');

		const unsafe = mount(Box, 'Box', {
			children: [text('Safe')],
			background: 'url(https://example.com/x.png)',
			width: 'calc(100% - 1px); color: red'
		});
		await expect.element(unsafe.getByText('Safe')).toBeInTheDocument();
		const el = unsafe.container.querySelector<HTMLElement>('[data-openui-box]')!;
		expect(el.getAttribute('style') ?? '').not.toContain('url(');
		expect(el.style.width).toBe('');
	});
});

describe('Spacer', () => {
	it('grows to fill free space and stays out of the accessibility tree', () => {
		const spacer = mount(Spacer, 'Spacer', {});
		const el = spacer.container.querySelector<HTMLElement>('[data-openui-spacer]')!;
		expect(el.getAttribute('aria-hidden')).toBe('true');
		expect(getComputedStyle(el).flexGrow).toBe('1');
	});
});

describe('Carousel', () => {
	const items = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon'].map(text);

	it('labels its slides and pages with the buttons', async () => {
		const screen = mount(Carousel, 'Carousel', { children: [items], itemWidth: 200 }, 400);
		const region = screen.getByRole('region', { name: 'Carousel' });
		await expect.element(region).toBeInTheDocument();
		await expect.element(screen.getByRole('group', { name: '1 of 5' })).toBeInTheDocument();
		const track = region.element() as HTMLElement;
		const prev = screen.getByRole('button', { name: 'Previous' });
		const next = screen.getByRole('button', { name: 'Next' });
		await expect.element(prev).toBeDisabled();
		await expect.element(next).toBeEnabled();
		await next.click();
		await expect.poll(() => track.scrollLeft).toBeGreaterThan(100);
		await expect.element(prev).toBeEnabled();
	});

	it('scrolls with the arrow keys once focused', async () => {
		const screen = mount(Carousel, 'Carousel', { children: items, itemWidth: 200 }, 400);
		const track = screen.getByRole('region', { name: 'Carousel' }).element() as HTMLElement;
		expect(track.tabIndex).toBe(0);
		track.focus();
		await userEvent.keyboard('{ArrowRight}');
		await expect.poll(() => track.scrollLeft).toBeGreaterThan(100);
		await userEvent.keyboard('{Home}');
		await expect.poll(() => track.scrollLeft).toBe(0);
	});

	it('shows no buttons when everything fits', async () => {
		const screen = mount(Carousel, 'Carousel', { children: items.slice(0, 2), itemWidth: 120 });
		await expect.element(screen.getByText('Beta')).toBeInTheDocument();
		expect(screen.container.querySelectorAll('button')).toHaveLength(0);
	});
});

describe('Popover', () => {
	it('opens its content from a text trigger and closes on Escape', async () => {
		const screen = mount(Popover, 'Popover', {
			trigger: 'What is APR?',
			content: [text('The yearly cost of a loan.')]
		});
		const trigger = screen.getByRole('button', { name: 'What is APR?' });
		await expect.element(trigger).toHaveAttribute('aria-expanded', 'false');
		await trigger.click();
		await expect.element(trigger).toHaveAttribute('aria-expanded', 'true');
		await expect.element(screen.getByText('The yearly cost of a loan.')).toBeVisible();
		await userEvent.keyboard('{Escape}');
		await expect.element(trigger).toHaveAttribute('aria-expanded', 'false');
	});

	it('gives an icon-only trigger a name and never nests a control in it', async () => {
		const screen = mount(Popover, 'Popover', {
			trigger: [node('Icon', { name: 'info', size: 'sm' })],
			content: 'Details'
		});
		await expect
			.element(screen.getByRole('button', { name: 'More information' }))
			.toBeInTheDocument();
		expect(screen.container.querySelector('[data-openui-icon="info"]')).not.toBeNull();

		const nested = mount(Popover, 'Popover', {
			trigger: [node('Button', { label: 'Open me' })],
			content: 'Hi'
		});
		const button = nested.getByRole('button', { name: 'Open me' }).element();
		expect(button.querySelector('button')).toBeNull();
	});
});

describe('Label and Quote', () => {
	it('renders a label and a cited quotation', async () => {
		const label = mount(Label, 'Label', { text: 'Notifications' });
		await expect.element(label.getByText('Notifications')).toBeInTheDocument();

		const quote = mount(Quote, 'Quote', { text: 'Less is more.', cite: 'Mies' });
		await expect.element(quote.getByText('Less is more.')).toBeInTheDocument();
		expect(quote.container.querySelector('blockquote')?.textContent).toContain('Less is more.');
		expect(quote.container.querySelector('figcaption cite')?.textContent).toBe('Mies');
	});

	it('draws a quote without a cite as a callout panel, not a quotation', async () => {
		const screen = mount(Quote, 'Quote', { text: 'Office closed on Friday.' });
		await expect.element(screen.getByRole('note')).toHaveTextContent('Office closed on Friday.');
		expect(screen.container.querySelector('blockquote')).toBeNull();
		expect(screen.container.querySelector('[data-openui-callout] svg')).not.toBeNull();
	});
});

describe('Markdown', () => {
	it('renders prose with the chat markdown', async () => {
		const screen = mount(Markdown, 'Markdown', { text: '## Notes\n\n- **one**\n- two' });
		await expect.element(screen.getByRole('heading', { name: 'Notes' })).toBeInTheDocument();
		await expect.element(screen.getByRole('listitem').first()).toHaveTextContent('one');
		expect(screen.container.querySelectorAll('li')).toHaveLength(2);
	});

	it('shows a nested openui fence as code instead of rendering it', async () => {
		const screen = mount(Markdown, 'Markdown', {
			text: 'Program:\n\n```openui\nroot = Col([Text("nested")])\n```'
		});
		await expect.element(screen.getByText(/root = Col/)).toBeInTheDocument();
		expect(screen.container.querySelector('[data-openui-card], [data-openui-root]')).toBeNull();
		expect(screen.container.querySelector('pre')).not.toBeNull();
	});
});

describe('Code', () => {
	it('shows a highlighted block with a copy button', async () => {
		const screen = mount(Code, 'Code', { code: 'const answer = 42;', language: 'ts' });
		await expect.element(screen.getByText('ts', { exact: true })).toBeInTheDocument();
		await expect.element(screen.getByRole('button', { name: /copy/i })).toBeInTheDocument();
		await expect.poll(() => screen.container.querySelector('pre')?.textContent).toContain('42');
	});

	it('fades long lines at the side with more to scroll to', async () => {
		const short = mount(Code, 'Code', { code: 'const a = 1;', language: 'ts' });
		await expect.poll(() => short.container.querySelector('pre')?.textContent).toContain('a = 1');
		const pre = short.container.querySelector('pre')!;
		expect(pre.hasAttribute('data-more-end')).toBe(false);
		expect(pre.hasAttribute('data-more-start')).toBe(false);

		const long = mount(
			Code,
			'Code',
			{ code: `const s = "${'x'.repeat(200)}";`, language: 'ts' },
			300
		);
		const scroller = () => long.container.querySelector('pre')!;
		await expect.poll(() => scroller().hasAttribute('data-more-end')).toBe(true);
		expect(scroller().hasAttribute('data-more-start')).toBe(false);
		expect(getComputedStyle(scroller()).maskImage).toContain('gradient');
		// Scrolled to the end, the fade moves to the start. Highlighting may still swap the
		// block for a new one, at its start again, so scroll until it holds.
		await expect
			.poll(() => {
				scroller().scrollLeft = scroller().scrollWidth;
				return scroller().hasAttribute('data-more-start');
			})
			.toBe(true);
		expect(scroller().hasAttribute('data-more-end')).toBe(false);
	});
});

describe('Math', () => {
	it('renders block and inline formulas with KaTeX', async () => {
		const block = mount(MathFormula, 'Math', { tex: 'E = mc^2' });
		await expect.poll(() => block.container.querySelector('.katex-display')).not.toBeNull();
		// MathML keeps the formula readable by screen readers.
		expect(block.container.querySelector('math')).not.toBeNull();

		const inline = mount(MathFormula, 'Math', { tex: 'x^2', inline: true });
		await expect.poll(() => inline.container.querySelector('span .katex')).not.toBeNull();
		expect(inline.container.querySelector('.katex-display')).toBeNull();
	});

	it('shows an error instead of throwing and keeps untrusted commands off', async () => {
		const screen = mount(MathFormula, 'Math', { tex: '\\href{https://example.com}{x} \\frac{' });
		await expect.poll(() => screen.container.querySelector('.katex, .katex-error')).not.toBeNull();
		expect(screen.container.querySelector('a[href]')).toBeNull();
	});
});

describe('Icon', () => {
	it('draws a known icon, decorative and sized', async () => {
		const screen = mount(Icon, 'Icon', { name: 'MapPin', size: 'lg', color: 'success' });
		const svg = screen.container.querySelector<SVGElement>('svg[data-openui-icon="map-pin"]');
		expect(svg).not.toBeNull();
		expect(svg!.getAttribute('aria-hidden')).toBe('true');
		expect(svg!.getBoundingClientRect().width).toBe(24);
	});

	it('draws nothing for an unknown name', async () => {
		const screen = mount(Icon, 'Icon', { name: 'definitely-not-an-icon' });
		expect(screen.container.querySelector('svg')).toBeNull();
	});

	it('has a glyph for every listed name and resolves aliases', () => {
		for (const name of ICON_NAMES) expect(ICONS[name], name).toBeDefined();
		expect(iconName('home')).toBe('house');
		expect(iconName('map_pin')).toBe('map-pin');
		expect(iconName('AlertTriangle')).toBe('triangle-alert');
		expect(iconName(42)).toBeNull();
	});
});

describe('markdown source helpers', () => {
	it('neutralizes openui fences and fences code safely', () => {
		expect(inertOpenUIFences('```openui\nx\n```')).toBe('```text\nx\n```');
		expect(inertOpenUIFences('~~~ openui-lang\nx\n~~~')).toBe('~~~text\nx\n~~~');
		expect(inertOpenUIFences('```ts\nx\n```')).toBe('```ts\nx\n```');
		expect(codeFence('a ``` b', 'js')).toBe('````js\na ``` b\n````');
		expect(codeFence('x', 'bad lang!')).toBe('```\nx\n```');
		expect(codeFence('x', 'openui')).toBe('```text\nx\n```');
	});
});
