/** Colors: tints and heatmap shades between two hex colors. */
import { defineFunction } from '@openuidev/lang-core';
import { z } from 'zod';
import { toNum } from './helpers.js';

const HEX = /^#?([\da-f]{3}|[\da-f]{6})$/i;

/** [r, g, b] of a hex color, or null. */
function channels(color: unknown): number[] | null {
	if (typeof color !== 'string') return null;
	const m = HEX.exec(color.trim());
	if (!m) return null;
	const hex = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1];
	return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

export const MixColor = defineFunction({
	name: 'MixColor',
	description: 'hex color t (0-1) of the way from → to',
	params: z.object({ from: z.string(), to: z.string(), t: z.number() }),
	returns: z.string().nullable(),
	fn: ({ from, to, t }) => {
		const a = channels(from);
		const b = channels(to);
		if (!a || !b) return null;
		const k = Math.min(1, Math.max(0, toNum(t) ?? 0));
		const mixed = a.map((v, i) =>
			Math.round(v + (b[i] - v) * k)
				.toString(16)
				.padStart(2, '0')
		);
		return `#${mixed.join('')}`;
	}
});

export const colorFunctions = [MixColor];
