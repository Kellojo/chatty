import { describe, expect, it } from 'vitest';
import { imageSource, youtubeVideo } from './media.js';
import {
	color,
	defaultMaxWidth,
	paint,
	pathData,
	textAttributes,
	transform,
	viewBox
} from './svg.js';

describe('youtubeVideo', () => {
	it('reads the id from every YouTube URL form', () => {
		for (const url of [
			'jNQXAC9IVRw',
			'https://youtu.be/jNQXAC9IVRw',
			'https://m.youtube.com/watch?v=jNQXAC9IVRw',
			'https://www.youtube.com/shorts/jNQXAC9IVRw',
			'https://www.youtube.com/embed/jNQXAC9IVRw',
			'https://www.youtube-nocookie.com/embed/jNQXAC9IVRw'
		])
			expect(youtubeVideo(url), url).toEqual({ id: 'jNQXAC9IVRw' });
		expect(youtubeVideo('https://youtu.be/jNQXAC9IVRw?t=90')).toEqual({
			id: 'jNQXAC9IVRw',
			start: 90
		});
	});
});

describe('imageSource', () => {
	it('shows data: images inline and names the host of remote ones', () => {
		expect(imageSource('data:image/png;base64,AAAA')).toEqual({
			kind: 'inline',
			src: 'data:image/png;base64,AAAA'
		});
		expect(imageSource('https://upload.wikimedia.org/a.jpg')).toEqual({
			kind: 'remote',
			src: 'https://upload.wikimedia.org/a.jpg',
			host: 'upload.wikimedia.org'
		});
		expect(imageSource('//evil.example/a.png')).toBeNull();
	});

	it('reads a relative path as a file in the chat’s workspace', () => {
		expect(imageSource('cannelloni-spinat.jpg', 'conv 1')).toEqual({
			kind: 'workspace',
			src: '/api/chat/conv%201/workspace-files/cannelloni-spinat.jpg',
			path: 'cannelloni-spinat.jpg'
		});
		// Outside a chat there is no workspace; URLs stay what they are.
		expect(imageSource('cannelloni-spinat.jpg')).toBeNull();
		expect(imageSource('https://example.com/a.jpg', 'c')?.kind).toBe('remote');
		expect(imageSource('../secret.png', 'c')).toBeNull();
		expect(imageSource('/etc/passwd', 'c')).toBeNull();
	});
});

describe('Svg sanitizers', () => {
	it('accepts theme tokens and plain CSS colours only', () => {
		expect(color('chart2')).toBe('var(--chart-2)');
		expect(color('danger')).toBe('var(--destructive)');
		expect(color('#3b82f6')).toBe('#3b82f6');
		expect(color('rgb(10 20 30 / 50%)')).toBe('rgb(10 20 30 / 50%)');
		expect(color('oklch(0.6 0.2 250deg)')).toBe('oklch(0.6 0.2 250deg)');
		for (const bad of ['url(#a)', 'red;x:y', 'var(--x)', 'rgb(url(a))', 'constructor('])
			expect(color(bad), bad).toBeUndefined();
	});

	it('keeps path data, transforms and viewBoxes that are only numbers and commands', () => {
		expect(pathData('M0 0 A 18 18 0 01 24 24')).toBe('M0 0 A 18 18 0 01 24 24');
		expect(pathData('L 1 1')).toBeUndefined();
		expect(pathData('M 0 0 L 1')).toBeUndefined();
		expect(transform('rotate(30 50 50) translate(1,2)')).toBe('rotate(30 50 50) translate(1,2)');
		expect(transform('rotate(30) url(x)')).toBeUndefined();
		expect(viewBox('-10 -10 20 20')).toBe('-10 -10 20 20');
		expect(viewBox('0 0 100')).toBe('0 0 100 100');
	});

	it('clamps stroke widths to 0-50', () => {
		expect(paint({ strokeWidth: 500 }, false)['stroke-width']).toBe(50);
		expect(paint({ strokeWidth: -3 }, false)['stroke-width']).toBe(0);
		expect(paint({}, false)['stroke-width']).toBe(2);
	});

	it('caps a drawing without a width sensibly for its viewBox', () => {
		expect(defaultMaxWidth('0 0 24 24')).toBe(96);
		expect(defaultMaxWidth('0 0 100 100')).toBe(280);
		expect(defaultMaxWidth('0 0 200 100')).toBe(300);
		expect(defaultMaxWidth('0 0 100 400')).toBe(130);
	});
});

describe('SvgText attributes', () => {
	it('sizes a label without a size for the screen, with a halo and bold weight', () => {
		const label = textAttributes({ x: 0, y: 0, weight: 'bold' }, 2);
		expect(label['font-size']).toBe(25);
		expect(label['font-weight']).toBe(700);
		expect(label['stroke-width']).toBe(6);
		expect(label.style).toContain('paint-order: stroke');
		expect(textAttributes({ size: 9 }, 2)['font-size']).toBe(9);
		// A large label's halo grows with it.
		expect(textAttributes({ size: 50 }, 1)['stroke-width']).toBe(11);
		const plain = textAttributes({ halo: false }, 1);
		expect(plain['stroke-width']).toBeUndefined();
		expect(plain.style).not.toContain('stroke');
	});

	it('leaves coloured text without a halo unless asked for one', () => {
		expect(textAttributes({ fill: 'muted' })['stroke-width']).toBe(3);
		expect(textAttributes({ fill: '#fff' })['stroke-width']).toBeUndefined();
		expect(textAttributes({ fill: 'background' }).style).not.toContain('stroke');
		expect(textAttributes({ fill: 'primary', halo: true })['stroke-width']).toBe(3);
	});
});
