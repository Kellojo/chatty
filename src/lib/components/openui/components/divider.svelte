<script lang="ts">
	import { Separator } from '$lib/components/ui/separator/index.js';
	import type { OpenUIComponentProps } from '../context.js';

	// Takes no props; declared so it fits the registry like every other component.
	// eslint-disable-next-line @typescript-eslint/no-unused-vars
	const _: OpenUIComponentProps = $props();
</script>

<!-- A real separator for assistive tech; a touch brighter in dark, where the border token is very faint. -->
<Separator decorative={false} class="my-1 dark:bg-foreground/15" />
