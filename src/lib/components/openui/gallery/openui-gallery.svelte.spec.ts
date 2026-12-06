import { describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import OpenUIGallery from './openui-gallery.svelte';
import GalleryExample from './gallery-example.svelte';

describe('Interactive UI gallery', () => {
	it('renders an example program like a reply would, its source a click away', async () => {
		const screen = render(GalleryExample, {
			example: {
				id: 'c-Badge-1',
				name: 'Badge',
				group: 'Content',
				program: 'root = Col([Badge("Shipped", "success")])'
			}
		});
		await expect.element(screen.getByText('Shipped')).toBeVisible();
		expect(document.querySelector('#c-Badge-1 [data-openui]')).not.toBeNull();

		await screen.getByRole('button', { name: 'Source', exact: true }).click();
		await expect
			.element(screen.getByText('root = Col([Badge("Shipped", "success")])'))
			.toBeVisible();
	});

	it('lists all 52 reference components and renders the examples in view', async () => {
		render(OpenUIGallery);
		const rows = document.querySelectorAll(
			'[data-gallery-table="reference-components"] [data-reference-row]'
		);
		expect(rows).toHaveLength(52);

		// Groups start closed; an example renders once its group is open and it nears the viewport.
		expect(document.querySelector('#c-Col-1 [data-openui]')).toBeNull();
		await page.getByRole('heading', { name: 'Layout' }).click();
		document.querySelector('#c-Col-1')?.scrollIntoView();
		await expect.poll(() => document.querySelector('#c-Col-1 [data-openui]')).not.toBeNull();
		expect(document.querySelector('#comp-stress-test [data-openui]')).toBeNull();
		await expect.element(page.getByRole('heading', { name: 'Compositions' })).toBeInTheDocument();
	});

	it('filters by name', async () => {
		const screen = render(OpenUIGallery);
		await screen.getByRole('searchbox').fill('Flashcard');
		await expect.poll(() => document.querySelectorAll('[data-gallery-component]').length).toBe(1);
		expect(document.querySelector('[data-gallery-component="Flashcard"]')).not.toBeNull();
		expect(document.querySelector('#functions')).toBeNull();
	});
});
