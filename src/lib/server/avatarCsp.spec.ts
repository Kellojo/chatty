import { describe, expect, it } from 'vitest';
import { OSM_TILE_ORIGIN } from '$lib/map-tiles.js';
import { allowAvatar } from './avatarCsp.js';

const csp = `default-src 'self'; img-src 'self' data: ${OSM_TILE_ORIGIN}; font-src 'self'`;

describe('allowAvatar', () => {
	it("adds only the avatar's site to the image sources", () => {
		expect(allowAvatar(csp, 'https://auth.example:6002/users/1/picture.png?v=1')).toBe(
			`default-src 'self'; img-src 'self' data: ${OSM_TILE_ORIGIN} https://auth.example:6002; font-src 'self'`
		);
	});

	it.each([
		null,
		undefined,
		'',
		'/local.png',
		'http://lan.example/a.png',
		'data:image/png;base64,AA'
	])('changes nothing for %s', (avatar) => {
		expect(allowAvatar(csp, avatar)).toBe(csp);
	});

	it('leaves the policies of files and rendered pages alone', () => {
		const sandboxed = "sandbox; img-src 'self' data:";
		expect(allowAvatar(sandboxed, 'https://auth.example/a.png')).toBe(sandboxed);
	});
});
