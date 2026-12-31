import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Markdown from './markdown.svelte';
import { mermaidLoadsRemote } from './mermaid-safe.js';

const HOST = 'mermaid-leak.example';

/** Requests the page made to the attacker's host, failed ones included. */
const leaks = () =>
	performance
		.getEntriesByType('resource')
		.map((entry) => entry.name)
		.filter((name) => name.includes(HOST));

const show = (diagram: string) =>
	render(Markdown, { content: `\`\`\`mermaid\n${diagram}\n\`\`\``, streaming: false });

const settled = (container: HTMLElement) =>
	expect
		.poll(
			() =>
				!!container.querySelector('[data-mermaid-svg] svg') ||
				/Mermaid|not shown|error/i.test(container.textContent ?? ''),
			{ timeout: 10_000 }
		)
		.toBe(true);

/** Each of these made the browser call out, or could, before a click. */
const ATTACKS: Record<string, string> = {
	'an image node': `flowchart TD\n A@{ img: "https://${HOST}/node", w: 60, h: 60 }`,
	'an image node with an escaped key': `flowchart TD\n A@{ "im\\u0067": "https://${HOST}/escaped", w: 60, h: 60 }`,
	'an image in a label': `flowchart TD\n A["<img src='https://${HOST}/label'/>"]`,
	'an entity-encoded image in a label': `flowchart TD\n A["#lt;img src='https://${HOST}/entity'/#gt;"]`,
	'a background in a label': `flowchart TD\n A["<b style='background:url(https://${HOST}/inline)'>x</b>"]`,
	'theme CSS': `%%{init: {"themeCSS": ".nodeLabel{background-image:url(https://${HOST}/theme)}"}}%%\nflowchart TD\n A[x]`,
	'theme CSS in front matter': `---\nconfig:\n  themeCSS: ".nodeLabel{background-image:url(https://${HOST}/matter)}"\n---\nflowchart TD\n A[x]`,
	'a node style': `flowchart TD\n A[x]\n style A background:url(https://${HOST}/style)`,
	'a class style': `flowchart TD\n A[x]:::c\n classDef c background-image:url(https://${HOST}/class)`,
	'an actor icon': `sequenceDiagram\n participant A\n properties A: {"icon": "https://${HOST}/icon.png"}\n A->>A: hi`,
	'a class diagram label': `classDiagram\n class A["<img src='https://${HOST}/cls'/>"]`
};

describe('Mermaid diagrams', () => {
	it.each(Object.entries(ATTACKS))('never load %s', async (_name, diagram) => {
		const { container } = await show(diagram);
		await settled(container);
		await new Promise((resolve) => setTimeout(resolve, 150));
		expect(leaks()).toEqual([]);
		expect(container.querySelector('image, [data-mermaid-svg] img')).toBeNull();
	});

	it('drop forms from labels', async () => {
		const { container } = await show(
			`flowchart TD\n A["<form method='post' action='/api/users'><button>Open</button></form>"]`
		);
		await settled(container);
		expect(container.querySelector('form')).toBeNull();
	});

	it.each([
		'flowchart TD\n A["One<br/>two"] --> B{ok?}\n style A fill:#eee,stroke:#333',
		'flowchart TD\n A@{ shape: cyl, label: "My database" }\n A e1@--> B\n e1@{ animate: true }',
		'sequenceDiagram\n participant A\n A->>B: load the image (png)',
		'classDiagram\n class Form {\n  <<form>>\n  +submit()\n }\n Form <|-- Login'
	])('still render ordinary ones: %s', async (diagram) => {
		expect(mermaidLoadsRemote(diagram)).toBe(false);
		const { container } = await show(diagram);
		await expect
			.poll(() => container.querySelector('[data-mermaid-svg] svg'), { timeout: 10_000 })
			.not.toBeNull();
	});
});
