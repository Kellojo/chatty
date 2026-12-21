import { describe, expect, it } from 'vitest';
import { modelSelection, parseModelEffort } from './effort.js';
import { parseModelSelection } from './options.js';

const claude = {
	optionDescriptors: [
		{ id: 'fastMode', label: 'Fast Mode', type: 'boolean' },
		{
			id: 'effort',
			label: 'Reasoning',
			type: 'select',
			options: [
				{ id: 'medium', label: 'Medium', isDefault: true },
				{ id: 'xhigh', label: 'Extra High' },
				{ id: 'ultrathink', label: 'Ultrathink' }
			],
			promptInjectedValues: ['ultrathink']
		}
	]
};

describe('t3 effort', () => {
	it('reads the levels, without the ones that only edit the prompt', () => {
		expect(parseModelEffort(claude)).toEqual({
			id: 'effort',
			levels: [
				{ value: 'medium', label: 'Medium' },
				{ value: 'xhigh', label: 'Extra High' }
			],
			default: 'medium'
		});
	});

	it('is null for models without effort levels', () => {
		expect(parseModelEffort(null)).toBeNull();
		expect(
			parseModelEffort({
				optionDescriptors: [
					{ id: 'thinking', type: 'boolean' },
					{ id: 'contextWindow', type: 'select', options: [{ id: '1m' }] }
				]
			})
		).toBeNull();
	});

	it("reads the effort of T3's default model", () => {
		expect(
			parseModelSelection({
				instanceId: 'codex',
				model: 'gpt',
				options: [
					{ id: 'fastMode', value: true },
					{ id: 'reasoningEffort', value: 'high' }
				]
			})
		).toEqual({ providerInstanceId: 'codex', model: 'gpt', effort: 'high' });
	});

	it('builds a selection, leaving options out when there are none', () => {
		expect(modelSelection('codex', 'gpt', null)).toEqual({ instanceId: 'codex', model: 'gpt' });
		expect(modelSelection('codex', 'gpt', { id: 'reasoningEffort', value: 'low' })).toEqual({
			instanceId: 'codex',
			model: 'gpt',
			options: [{ id: 'reasoningEffort', value: 'low' }]
		});
	});
});
