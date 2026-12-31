import { render } from 'svelte/server';
import { expect, it } from 'vitest';
import UserAvatar from './UserAvatar.svelte';

it('renders the picture on the server without inline handlers, which the CSP blocks', () => {
	const { body } = render(UserAvatar, {
		props: { name: 'Tea Ula', image: 'data:image/png;base64,x' }
	});
	expect(body).toContain('<img');
	expect(body).not.toMatch(/\son(error|load)=/);
});
