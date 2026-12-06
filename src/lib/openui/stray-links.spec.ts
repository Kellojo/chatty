import { describe, expect, it } from 'vitest';
import { fenceStrayLinks } from './stray-links.js';

describe('fenceStrayLinks', () => {
	it('turns a sources line written as text into a sources fence', () => {
		const md =
			'Try this [1].\n\n```openui\nroot = Col([video])\n```\n\nLinks([https://www.youtube.com/watch?v=VaoV1PrYft4, "https://b.example/x"])';
		expect(fenceStrayLinks(md)).toBe(
			'Try this [1].\n\n```openui\nroot = Col([video])\n```\n\n```openui\nroot = Col([Links(["https://www.youtube.com/watch?v=VaoV1PrYft4", "https://b.example/x"])])\n```'
		);
	});

	it('leaves fenced code, prose mentions and URL-less lines alone', () => {
		for (const md of [
			'```openui\nroot = Col([a])\nLinks(["https://a.example"])\n```',
			'~~~\nLinks([https://a.example])\n~~~',
			'Use Links([https://a.example]) to cite.',
			'Links([])',
			'Plain text'
		])
			expect(fenceStrayLinks(md)).toBe(md);
	});
});
