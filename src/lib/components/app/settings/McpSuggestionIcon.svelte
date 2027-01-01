<script lang="ts" module>
	// Small files on purpose not inlined: most are only seen once the list is expanded.
	const ICONS = import.meta.glob<string>('$lib/assets/mcp/*.webp', {
		eager: true,
		query: '?url&no-inline',
		import: 'default'
	});
	const BY_ID = new Map(
		Object.entries(ICONS).map(([path, src]) => [path.slice(path.lastIndexOf('/') + 1, -5), src])
	);
</script>

<script lang="ts">
	let { id }: { id: string } = $props();
</script>

<!-- A white tile in both themes: many of these logos are black on transparent. -->
<img
	src={BY_ID.get(id)}
	alt=""
	class="size-8 shrink-0 rounded-lg bg-white object-contain ring-1 ring-foreground/10"
	loading="lazy"
	decoding="async"
/>
