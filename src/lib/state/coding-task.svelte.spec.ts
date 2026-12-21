import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	effectiveDefaultModel,
	type CodingEnvironment,
	type CodingModelChoice
} from '$lib/coding-environments.js';
import { CodingTaskState, encodeCodingModel, type CodingOptions } from './coding-task.svelte.js';

const STORAGE_KEY = 'chatty.codingTask.last';

const env = (id: string) => ({ id, name: id }) as CodingEnvironment;

const model = (providerInstanceId: string, slug: string, levels: string[]) => ({
	providerInstanceId,
	provider: 'claudeAgent',
	providerLabel: 'Claude',
	model: slug,
	label: slug,
	favorite: false,
	effort: {
		id: 'effort',
		levels: levels.map((value) => ({ value, label: value })),
		default: 'medium'
	}
});

const options = (
	models: CodingOptions['models'],
	defaultModel: CodingOptions['defaultModel']
): CodingOptions => ({
	projects: ['p1', 'p2'].map((id) => ({
		id,
		title: id,
		defaultBranch: null,
		isGitRepo: false,
		defaultModel,
		defaultAutonomy: null,
		defaultWorkspaceMode: null
	})),
	models,
	defaultModel,
	defaultAutonomy: null,
	defaultWorkspaceMode: null
});

const OPTIONS: Record<string, CodingOptions> = {
	a: options(
		[
			model('claudeAgent', 'opus', ['low', 'medium', 'high']),
			model('claudeAgent', 'sonnet', ['medium'])
		],
		{ providerInstanceId: 'claudeAgent', model: 'sonnet' }
	),
	// The same model under another instance, and a T3 default with its own effort.
	b: options(
		[model('work', 'sonnet', ['medium', 'high']), model('work', 'opus', ['medium', 'high'])],
		{ providerInstanceId: 'work', model: 'sonnet', effort: 'high' }
	),
	c: options([model('claudeAgent', 'haiku', ['low', 'medium'])], null)
};

beforeEach(() => {
	localStorage.removeItem(STORAGE_KEY);
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string) => {
			const id = new URL(url, 'http://x').searchParams.get('environmentId')!;
			return Response.json(
				url.includes('/branches') ? { isRepo: false, branches: [] } : OPTIONS[id]
			);
		})
	);
});

afterEach(() => {
	vi.unstubAllGlobals();
	localStorage.removeItem(STORAGE_KEY);
});

const opusHigh: CodingModelChoice = {
	provider: 'claudeAgent',
	providerInstanceId: 'claudeAgent',
	model: 'opus',
	effort: 'high'
};

describe('CodingTaskState default model', () => {
	it('applies the saved model and effort on every environment that has it', async () => {
		const onModelChange = vi.fn();
		const task = new CodingTaskState([env('a'), env('b'), env('c')], {
			defaultModel: opusHigh,
			onModelChange
		});
		await task.selectEnvironment('a');
		expect(task.draft).toMatchObject({
			providerInstanceId: 'claudeAgent',
			model: 'opus',
			effort: { id: 'effort', value: 'high' }
		});
		await task.selectEnvironment('b');
		expect(task.draft).toMatchObject({
			providerInstanceId: 'work',
			model: 'opus',
			effort: { id: 'effort', value: 'high' }
		});
		// Not offered here: the environment's own model stands in, and the choice is kept.
		await task.selectEnvironment('c');
		expect(task.choiceAvailable).toBe(false);
		expect(task.draft).toMatchObject({ model: 'haiku', effort: { value: 'medium' } });
		await task.selectEnvironment('a');
		expect(task.draft).toMatchObject({ model: 'opus', effort: { value: 'high' } });
		expect(onModelChange).not.toHaveBeenCalled();
	});

	it("follows T3's default model and effort until the user picks", async () => {
		const onModelChange = vi.fn();
		const task = new CodingTaskState([env('b')], { onModelChange });
		await task.selectEnvironment('b');
		expect(task.draft).toMatchObject({ model: 'sonnet', effort: { value: 'high' } });

		task.setModel(encodeCodingModel({ providerInstanceId: 'work', model: 'opus' }));
		expect(task.effortValue).toBe('medium');
		task.setEffort('high');
		expect(onModelChange).toHaveBeenLastCalledWith({ ...opusHigh, providerInstanceId: 'work' });

		task.resetModel();
		expect(onModelChange).toHaveBeenLastCalledWith(null);
		expect(task.draft).toMatchObject({ model: 'sonnet', effort: { value: 'high' } });
	});

	it('marks the saved default, and the T3 default where it is not offered', () => {
		const marked = (id: string, choice: CodingModelChoice | null) => {
			const start = effectiveDefaultModel(OPTIONS[id].models, choice, OPTIONS[id].defaultModel);
			return start && [start.model.model, start.effort];
		};
		expect(marked('a', opusHigh)).toEqual(['opus', 'high']);
		expect(marked('b', opusHigh)).toEqual(['opus', 'high']);
		expect(marked('b', { ...opusHigh, model: 'gone' })).toEqual(['sonnet', 'high']);
		expect(marked('a', null)).toEqual(['sonnet', 'medium']);
	});

	it("uses a model's own default where it lacks the saved level", async () => {
		const task = new CodingTaskState([env('a')], { defaultModel: opusHigh });
		await task.selectEnvironment('a');
		task.setModel(encodeCodingModel({ providerInstanceId: 'claudeAgent', model: 'sonnet' }));
		expect(task.effortValue).toBe('medium');
		task.setModel(encodeCodingModel({ providerInstanceId: 'claudeAgent', model: 'opus' }));
		expect(task.effortValue).toBe('high');
	});

	it('turns a model remembered by this browser into the setting, keeping the project', async () => {
		localStorage.setItem(
			STORAGE_KEY,
			JSON.stringify({
				environmentId: 'a',
				projectId: 'p2',
				modelChoice: { providerInstanceId: 'claudeAgent', model: 'opus' }
			})
		);
		const onModelChange = vi.fn();
		const task = new CodingTaskState([env('a')], { onModelChange });
		await task.selectEnvironment('a');
		expect(onModelChange).toHaveBeenCalledExactlyOnceWith({ ...opusHigh, effort: null });
		expect(task.projectId).toBe('p2');
		expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).not.toHaveProperty('modelChoice');
	});
});
