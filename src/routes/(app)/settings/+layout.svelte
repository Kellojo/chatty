<script lang="ts">
	import { page } from '$app/state';
	import PageHeader from '$lib/components/app/PageHeader.svelte';
	import { resolve } from '$app/paths';
	import SettingsIcon from '@lucide/svelte/icons/settings';
	import { SETTINGS_GROUPS, sectionPath, visibleSettingsSections } from '$lib/settings-sections.js';
	import type { LayoutData } from './$types';

	let { data, children }: { data: LayoutData; children: import('svelte').Snippet } = $props();

	// Keep the active phone tab in view; later sections sit past the right edge.
	let tabStrip = $state<HTMLElement | null>(null);
	$effect(() => {
		void page.url.pathname;
		const active = tabStrip?.querySelector<HTMLElement>('[aria-current="page"]');
		if (!tabStrip || !active) return;
		const left = active.offsetLeft - (tabStrip.clientWidth - active.offsetWidth) / 2;
		tabStrip.scrollTo({ left: Math.max(0, left) });
	});

	const isAdmin = $derived(data.user.role === 'admin');
	const visibleSections = $derived(
		visibleSettingsSections(isAdmin, data.privateData?.enabled ?? false)
	);
	const visibleGroups = $derived(
		SETTINGS_GROUPS.map((name) => ({
			name,
			items: visibleSections.filter((section) => section.group === name)
		})).filter((group) => group.items.length > 0)
	);
	const isActive = (href: string) => page.url.pathname.startsWith(href);
</script>

<div class="flex min-h-0 flex-1 [scrollbar-gutter:stable] flex-col overflow-y-auto">
	<div class="page-column flex flex-col gap-4 md:gap-6">
		<!-- Phones: the page title over the tabs. Wider: the title heads the section list,
		     so the open section's own heading is the only one above its content. -->
		<div class="md:hidden">
			<!-- No description: the open section's own one follows right under the tabs. -->
			<PageHeader title="Settings" icon={SettingsIcon} />
		</div>

		<!-- Phones and tablets: one scrollable row of tabs, like the Usage page. -->
		<nav
			bind:this={tabStrip}
			class="relative -mx-4 flex [scrollbar-width:none] gap-1 overflow-x-auto overflow-y-hidden border-b [mask-image:linear-gradient(to_right,transparent,black_1rem,black_calc(100%-2.5rem),transparent)] pr-10 pl-4 md:hidden"
			aria-label="Settings sections"
		>
			{#each visibleSections as section, i (section.href)}
				{#if i > 0 && section.group !== visibleSections[i - 1].group}
					<!-- Group break (You / Models / Integrations / Admin), as in the desktop sidebar. -->
					<span class="my-2.5 w-px shrink-0 bg-border" aria-hidden="true"></span>
				{/if}
				<a
					href={resolve(sectionPath(section))}
					aria-current={isActive(section.href) ? 'page' : undefined}
					class="shrink-0 border-b-2 px-3 py-2.5 text-sm whitespace-nowrap transition-colors {isActive(
						section.href
					)
						? 'border-foreground font-medium text-foreground'
						: 'border-transparent text-muted-foreground hover:text-foreground'}"
				>
					{section.label}
				</a>
			{/each}
		</nav>

		<div class="flex gap-8">
			<nav
				class="sticky top-6 -ml-3 hidden w-52 shrink-0 flex-col gap-4 self-start md:flex"
				aria-label="Settings sections"
			>
				<!-- Lifted onto the app's top row, like every page title (PageHeader). -->
				<h1 class="-mt-3.5 flex min-h-9 items-center gap-2 px-3 text-xl font-semibold">
					<SettingsIcon class="size-5 shrink-0" />
					Settings
				</h1>
				{#each visibleGroups as group (group.name)}
					<div class="flex flex-col gap-0.5">
						<h2 class="px-3 pb-1 text-xs font-medium text-muted-foreground">{group.name}</h2>
						{#each group.items as section (section.href)}
							<a
								href={resolve(sectionPath(section))}
								aria-current={isActive(section.href) ? 'page' : undefined}
								class="flex items-center gap-2.5 rounded-lg px-3 py-1.5 text-sm transition-colors {isActive(
									section.href
								)
									? 'bg-accent font-medium text-accent-foreground'
									: 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'}"
							>
								<section.icon class="size-4 shrink-0" aria-hidden="true" />
								{section.label}
							</a>
						{/each}
					</div>
				{/each}
			</nav>
			<!-- Desktop: the section heading centres on the Settings title's row. -->
			<main class="flex min-w-0 flex-1 flex-col gap-6 md:-mt-2.5">
				{@render children()}
			</main>
		</div>
	</div>
</div>
