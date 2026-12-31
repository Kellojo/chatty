import { expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import UserAvatar from './UserAvatar.svelte';

it('shows the initials when the picture does not load', async () => {
	const screen = render(UserAvatar, { name: 'Tea Ula', image: 'data:image/png;base64,broken' });
	await expect.element(screen.getByText('TU')).toBeInTheDocument();
	expect(screen.container.querySelector('img')).toBeNull();
});
