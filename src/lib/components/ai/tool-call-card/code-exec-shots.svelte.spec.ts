import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { commands, page as browserPage } from 'vitest/browser';
import { setMode } from 'mode-watcher';
import '../../../../routes/layout.css';
import type { NestedToolCall } from '$lib/code-exec-tool.js';
import Harness from './SubagentShotHarness.svelte';

/**
 * Screenshots of a code_exec script's tool calls in its "Run code" row:
 * `VITE_CODE_EXEC_SHOTS=<dir> pnpm exec vitest run --project client code-exec-shots`.
 */
const SHOTS = import.meta.env.VITE_CODE_EXEC_SHOTS as string | undefined;

vi.mock('stick-to-bottom-svelte', () => ({
	StickToBottom: class {
		isAtBottom = true;
		isNearBottom = true;
		escapedFromLock = false;
		scrollTop = 0;
		targetScrollTop = 0;
		scrollToBottom() {
			return Promise.resolve(true);
		}
		stopScroll() {}
	}
}));

const NOW = Date.now();
const CODE = `const states = await callTool('GetLiveContext', {});
const hot = states.filter((s) => s.domain === 'sensor' && +s.state > 24);
for (const s of hot) {
  await callTool('HassTurnOn', { area: s.area, domain: ['fan'] });
}
return hot.map((s) => \`\${s.name}: \${s.state}°C\`);`;

const lean = (calls: NestedToolCall[]) =>
	calls.map(({ id, tool, server, status, startedAt, durationMs }) => ({
		id,
		tool,
		server,
		status,
		startedAt,
		...(durationMs !== undefined ? { durationMs } : {})
	}));

const DONE_CALLS: NestedToolCall[] = [
	{
		id: 'c:1',
		tool: 'GetLiveContext',
		server: 'homeassistant',
		status: 'done',
		startedAt: NOW - 4200,
		durationMs: 820,
		input: '{}',
		preview:
			'[{"name":"Kitchen","domain":"sensor","state":"25.5","area":"Kitchen"},{"name":"Office","domain":"sensor","state":"26.1","area":"Office"},{"name":"Bath",…'
	},
	{
		id: 'c:2',
		tool: 'HassTurnOn',
		server: 'homeassistant',
		status: 'done',
		startedAt: NOW - 3300,
		durationMs: 410,
		input: '{"area":"Kitchen","domain":["fan"]}',
		preview: '"Turned on the fan in Kitchen"'
	},
	{
		id: 'c:3',
		tool: 'HassTurnOn',
		server: 'homeassistant',
		status: 'done',
		startedAt: NOW - 2800,
		durationMs: 390,
		input: '{"area":"Office","domain":["fan"]}',
		preview: '"Turned on the fan in Office"'
	}
];

const output = (text: string, calls: NestedToolCall[], isError = false) => ({
	content: [{ type: 'text', text }],
	isError,
	toolCalls: calls
});

const part = (state: string, extra: Record<string, unknown>, id: string) => ({
	type: 'dynamic-tool',
	toolName: 'code_exec',
	toolCallId: id,
	state,
	input: { code: CODE },
	...extra
});

const ROWS = [
	{
		label: 'running',
		active: true,
		part: part(
			'output-available',
			{
				preliminary: true,
				output: {
					content: [],
					toolCalls: lean([
						DONE_CALLS[0],
						DONE_CALLS[1],
						{ ...DONE_CALLS[2], status: 'running', durationMs: undefined, startedAt: NOW - 1200 }
					])
				}
			},
			'run'
		)
	},
	{
		label: 'done',
		active: false,
		part: part(
			'output-available',
			{
				output: output(
					'Result: ["Kitchen: 25.5°C","Office: 26.1°C"]\n\nTool calls (3): homeassistant/GetLiveContext ×1, homeassistant/HassTurnOn ×2',
					DONE_CALLS
				)
			},
			'done'
		)
	},
	{
		label: 'failed call',
		active: false,
		part: part(
			'output-available',
			{
				output: output(
					'error: Execution failed: [homeassistant/HassTurnOn] No device named fan in area Garage\n\nTool calls (2): homeassistant/GetLiveContext ×1, homeassistant/HassTurnOn ×1 – failed: homeassistant/HassTurnOn ×1 (No device named fan in area Garage)',
					[
						DONE_CALLS[0],
						{
							...DONE_CALLS[1],
							id: 'c:2',
							status: 'failed',
							input: '{"area":"Garage","domain":["fan"]}',
							preview: undefined,
							error: 'No device named fan in area Garage'
						}
					],
					true
				)
			},
			'failed'
		)
	},
	{
		label: 'stopped',
		active: false,
		part: part(
			'output-available',
			{
				preliminary: true,
				output: {
					content: [],
					toolCalls: lean([
						DONE_CALLS[0],
						{ ...DONE_CALLS[1], status: 'running', durationMs: undefined }
					])
				}
			},
			'stopped'
		)
	}
];

const FIXED_FONTS = document.createElement('style');
FIXED_FONTS.textContent = [
	'*{font-family:Arial,Helvetica,sans-serif !important}',
	"code,pre,kbd,samp,.font-mono,.font-mono *{font-family:'Courier New',monospace !important}"
].join('');
document.head.appendChild(FIXED_FONTS);

async function theme(t: 'light' | 'dark') {
	document.documentElement.classList.toggle('dark', t === 'dark');
	setMode(t);
	document.body.style.margin = '0';
	document.body.style.background = 'var(--background)';
}

/** The rendered state as a self-contained HTML file (see subagent-shots for why). */
async function shoot(name: string, el: Element, width: number) {
	await new Promise((r) => setTimeout(r, 300));
	const css = [...document.styleSheets]
		.map((sheet) => {
			try {
				return [...sheet.cssRules].map((rule) => rule.cssText).join('\n');
			} catch {
				return '';
			}
		})
		.join('\n');
	const dark = document.documentElement.classList.contains('dark');
	const html = `<!doctype html><html class="${dark ? 'dark' : ''}" style="color-scheme:${dark ? 'dark' : 'light'}"><head><meta charset="utf-8"><style>${css}</style></head><body style="margin:0;background:var(--background);width:${width}px">${el.outerHTML}</body></html>`;
	await commands.writeFile(`${SHOTS}/${name}.html`, html);
}

function click(container: Element, selector: string) {
	container.querySelector<HTMLButtonElement>(selector)?.click();
}

describe.skipIf(!SHOTS)('code_exec tool call screenshots', () => {
	for (const vp of [
		{ name: 'desktop', width: 760 },
		{ name: 'mobile', width: 390 }
	]) {
		for (const t of ['light', 'dark'] as const) {
			it(`rows-${vp.name}-${t}`, async () => {
				await theme(t);
				await browserPage.viewport(vp.width, 2000);
				const screen = render(Harness, { rows: ROWS });
				await expect.poll(() => screen.container.textContent).toContain('3 tool calls');
				await shoot(`rows-${vp.name}-${t}`, screen.container.firstElementChild!, vp.width);
			});

			it(`open-${vp.name}-${t}`, async () => {
				await theme(t);
				await browserPage.viewport(vp.width, 3000);
				const screen = render(Harness, {
					rows: ROWS.filter((r) => r.label === 'done' || r.label === 'failed call')
				});
				for (const label of ['done', 'failed call']) {
					click(screen.container, `[data-row="${label}"] button[aria-expanded]`);
				}
				await expect.poll(() => screen.container.textContent).toContain('Tool calls');
				// Open one nested call of each to show its input and result.
				const nested = (label: string, i: number) =>
					screen.container.querySelectorAll<HTMLButtonElement>(
						`[data-row="${label}"] li > button[aria-expanded]`
					)[i];
				nested('done', 1)?.click();
				nested('failed call', 1)?.click();
				await expect.poll(() => screen.container.textContent).toContain('Turned on the fan');
				await shoot(`open-${vp.name}-${t}`, screen.container.firstElementChild!, vp.width);
			});
		}
	}
});
