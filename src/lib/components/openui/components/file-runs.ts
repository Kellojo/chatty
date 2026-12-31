import { isElementNode, type ElementNode } from '@openuidev/lang-core';

const isFile = (value: unknown): value is ElementNode =>
	isElementNode(value) && value.typeName === 'File';

/**
 * Children with each run of Files gathered into one `Files` node, which lays them out side by
 * side. A single File is wrapped too, so it stays mounted when a second one streams in after it.
 */
export function groupFiles(children: unknown): unknown {
	if (!Array.isArray(children)) return children;
	const out: unknown[] = [];
	let run: ElementNode[] | null = null;
	for (const child of children) {
		// `@Each` gives its Files as a list of their own.
		const files: unknown[] = Array.isArray(child) ? child.flat(Infinity) : [child];
		if (!files.length || !files.every(isFile)) {
			run = null;
			out.push(child);
		} else if (run) {
			run.push(...files);
		} else {
			run = [...files];
			const id = files[0].statementId;
			out.push({
				type: 'element',
				typeName: 'Files',
				props: { children: run },
				partial: false,
				hasDynamicProps: false,
				...(id && { statementId: `${id}:files` })
			} satisfies ElementNode);
		}
	}
	return out;
}
