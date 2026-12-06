import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import type { ElementNode } from '@openuidev/lang-core';
import TestHost from './test-host.svelte';
import Svg from './svg.svelte';
import SvgShape from './svg-shape.svelte';
import '../../../../../routes/layout.css';

const el = (typeName: string, props: Record<string, unknown>): ElementNode => ({
	type: 'element',
	typeName,
	props,
	partial: false,
	hasDynamicProps: false
});

const SVG_NS = 'http://www.w3.org/2000/svg';
const ALLOWED = new Set([
	'svg',
	'g',
	'circle',
	'ellipse',
	'rect',
	'line',
	'path',
	'polyline',
	'polygon',
	'text'
]);

function drawing(children: unknown[], props: Record<string, unknown> = {}) {
	return render(TestHost, {
		component: Svg,
		node: el('Svg', { children, viewBox: '0 0 200 100', ...props })
	});
}

describe('OpenUI Svg', () => {
	it('draws its shapes as SVG elements, scaled to the column', async () => {
		const screen = drawing(
			[
				el('Rect', { x: 10, y: 10, width: 50, height: 40, rx: 4, fill: 'chart1' }),
				el('Circle', { cx: 100, cy: 50, r: 20 }),
				el('Ellipse', { cx: 150, cy: 50, rx: 20, ry: 10, stroke: 'primary' }),
				el('Line', { x1: 0, y1: 95, x2: 200, y2: 95 }),
				el('Path', { d: 'M 10 90 Q 50 60 90 90 Z', fill: 'success' }),
				el('Polyline', { points: '0,0 20,10 40,0' }),
				el('Polygon', { points: '160,90 170,70 180,90' }),
				el('SvgText', { text: 'Label', x: 100, y: 20, anchor: 'middle', weight: 'semibold' }),
				el('G', {
					children: [el('Circle', { cx: 5, cy: 5, r: 2 })],
					transform: 'translate(10 0) rotate(30 50 50)',
					opacity: 0.5
				})
			],
			{ label: 'A test drawing' }
		);
		const svg = screen.getByRole('img', { name: 'A test drawing' });
		await expect.element(svg).toBeInTheDocument();
		const root = svg.element() as SVGSVGElement;
		expect(root.getAttribute('viewBox')).toBe('0 0 200 100');
		for (const tag of ['rect', 'circle', 'ellipse', 'line', 'path', 'polyline', 'polygon', 'g'])
			expect(root.querySelector(tag)?.namespaceURI, tag).toBe(SVG_NS);
		expect(root.querySelector('text')?.textContent).toBe('Label');
		expect(root.querySelector('text')?.getAttribute('text-anchor')).toBe('middle');
		expect(root.querySelector('g')?.getAttribute('transform')).toBe(
			'translate(10 0) rotate(30 50 50)'
		);
		expect(root.querySelector('path')?.getAttribute('d')).toBe('M 10 90 Q 50 60 90 90 Z');
		// Shapes really draw: the rect has a size in the layout.
		expect((root.querySelector('rect') as SVGRectElement).getBBox().width).toBe(50);
		// Responsive: fills the container up to a cap derived from the viewBox.
		expect(root.style.width).toBe('100%');
		expect(root.style.maxWidth).toBe('300px');
	});

	it('follows the theme: default paint is the text colour, tokens are CSS variables', async () => {
		const screen = drawing([
			el('Circle', { cx: 10, cy: 10, r: 5 }),
			el('Rect', { x: 0, y: 0, width: 5, height: 5, fill: 'muted' }),
			el('Line', { x1: 0, y1: 0, x2: 10, y2: 10 })
		]);
		await expect.element(screen.getByRole('img', { includeHidden: true })).toBeInTheDocument();
		const root = screen.container.querySelector('svg')!;
		const [circle, rect, line] = ['circle', 'rect', 'line'].map((t) => root.querySelector(t)!);
		expect((circle as SVGElement).style.fill).toBe('currentcolor');
		expect((line as SVGElement).style.stroke).toBe('currentcolor');
		expect(line.getAttribute('stroke-width')).toBe('2');
		const html = document.documentElement;
		const fills: string[] = [];
		for (const dark of [false, true]) {
			html.classList.toggle('dark', dark);
			const fill = getComputedStyle(rect).fill;
			expect(fill).not.toBe('none');
			expect(getComputedStyle(circle).fill).toBe(getComputedStyle(root).color);
			fills.push(fill);
		}
		html.classList.remove('dark');
		expect(fills[0]).not.toBe(fills[1]);
	});

	it('creates only its own elements, without URLs, scripts or event attributes', async () => {
		const screen = drawing([
			// Props the kit doesn't have are ignored, whatever they hold.
			el('Circle', {
				cx: 10,
				cy: 10,
				r: 5,
				onclick: 'alert(1)',
				href: 'https://evil.example/',
				'xlink:href': 'javascript:alert(1)',
				fill: 'url(https://evil.example/x.svg#p)'
			}),
			el('Rect', { x: 0, y: 0, width: 5, height: 5, fill: 'red; background: url(//evil.example)' }),
			el('Rect', { x: 0, y: 0, width: 5, height: 5, stroke: 'var(--x, url(//evil.example))' }),
			el('Path', { d: 'M0 0 L10 10 url(https://evil.example)' }),
			el('Path', { d: 'M 0 0 A 18 18 0 0 1 24' }), // cut off mid-stream
			el('Polygon', { points: '0,0 10,10 javascript:alert(1)' }),
			el('G', { children: [el('Circle', { cx: 1, cy: 1, r: 1 })], transform: 'url(#x)' }),
			el('G', { children: [], transform: 'rotate(1 2)' }), // wrong arity
			el('SvgText', {
				text: '<script>alert(1)</script>',
				x: 0,
				y: 0,
				fill: 'expression(alert(1))'
			}),
			// Not part of the kit: never drawn.
			el('foreignObject', { children: ['<img src=x onerror=alert(1)>'] }),
			el('script', { text: 'alert(1)' }),
			el('image', { href: 'https://evil.example/x.png' })
		]);
		const root = screen.container.querySelector('svg')!;
		await expect.element(screen.getByText('<script>alert(1)</script>')).toBeInTheDocument();
		for (const node of [root, ...root.querySelectorAll('*')]) {
			expect(ALLOWED, node.localName).toContain(node.localName);
			for (const attr of node.attributes) {
				expect(attr.name).not.toMatch(/^on|href/i);
				expect(attr.value).not.toMatch(/url\(|javascript:|expression|evil/i);
			}
		}
		const [circle] = root.querySelectorAll('circle');
		expect(circle.style.fill).toBe('none');
		const paths = root.querySelectorAll('path');
		expect([...paths].map((p) => p.hasAttribute('d'))).toEqual([false, false]);
		expect(root.querySelector('polygon')?.hasAttribute('points')).toBe(false);
		expect([...root.querySelectorAll('g')].map((g) => g.hasAttribute('transform'))).toEqual([
			false,
			false
		]);
		// The text is text, never markup.
		expect(root.querySelector('text')?.children.length).toBe(0);
		expect(root.querySelector('text')?.style.fill).toBe('currentcolor');
	});

	it('sizes labels without a size at ~12px on screen, whatever the viewBox', async () => {
		for (const box of ['0 0 24 24', '0 0 2000 1000']) {
			const screen = render(TestHost, {
				component: Svg,
				node: el('Svg', {
					viewBox: box,
					width: 240,
					children: [el('SvgText', { text: 'Hi', x: 1, y: 10 })]
				})
			});
			const root = screen.container.querySelector('svg')!;
			const text = root.querySelector('text')!;
			expect(root.classList).toContain('overflow-hidden');
			await expect
				.poll(() => text.getBoundingClientRect().height / 1.2, { timeout: 2000 })
				.toBeGreaterThan(10);
			expect(text.getBoundingClientRect().height).toBeLessThan(20);
			screen.unmount();
		}
	});

	it('falls back to a 0-100 grid for a bad viewBox and shows other children below', async () => {
		const screen = render(TestHost, {
			component: Svg,
			node: el('Svg', {
				viewBox: '0 0 0 0',
				children: [
					el('Circle', { cx: 50, cy: 50, r: 10 }),
					el('Text', { text: 'Below the drawing' })
				]
			})
		});
		await expect.element(screen.getByText('Below the drawing')).toBeInTheDocument();
		const root = screen.container.querySelector('svg')!;
		expect(root.getAttribute('viewBox')).toBe('0 0 100 100');
		expect(root.getAttribute('aria-hidden')).toBe('true');
		expect(root.contains(screen.getByText('Below the drawing').element())).toBe(false);
		expect(root.querySelectorAll('circle')).toHaveLength(1);
	});

	it('draws a shape outside an Svg in its own small drawing', async () => {
		const screen = render(TestHost, {
			component: SvgShape,
			node: el('Rect', { x: 10, y: 10, width: 80, height: 80, rx: 10, fill: 'primary' })
		});
		const root = screen.container.querySelector('svg')!;
		expect(root.getAttribute('viewBox')).toBe('0 0 100 100');
		expect(root.querySelector('rect')?.namespaceURI).toBe(SVG_NS);
		expect(root.getBoundingClientRect().width).toBe(160);
	});
});
