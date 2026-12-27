import type { ToolImageSource } from '$lib/components/ai/tool-call-card/tool-output-context.js';
import type { SubagentImage } from '$lib/subagent-tool.js';
import { basename, viewedImagePath } from '$lib/tool-meta.js';
import { toolName, type IndexedPart } from './timeline.js';

/** The images these steps opened, where the page can show them. */
export function viewedImages(
	items: IndexedPart[],
	imageSource: ToolImageSource | undefined
): SubagentImage[] {
	if (!imageSource) return [];
	return items.flatMap(({ part }) => {
		const id = (part as { toolCallId?: string }).toolCallId;
		if (!id || part.state !== 'output-available') return [];
		const path = viewedImagePath(toolName(part), part.input);
		const source = path && imageSource(id);
		return source ? [{ id, name: basename(path), at: null, ...source }] : [];
	});
}
