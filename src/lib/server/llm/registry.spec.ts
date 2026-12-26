import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

async function loadModules() {
	vi.resetModules();
	process.env.DATABASE_PATH = ':memory:';
	process.env.APP_SECRET = 'test-secret-test-secret';
	const [{ getDb }, providers, models, registry] = await Promise.all([
		import('../db/index.js'),
		import('../db/repo/providers.js'),
		import('../db/repo/models.js'),
		import('./registry.js')
	]);
	return { db: getDb(), providers, models, registry };
}

// Every test loads the modules afresh; the first load is slow under a busy test run.
describe('llm registry', { timeout: 30_000 }, () => {
	beforeEach(() => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () =>
				Promise.resolve(
					new Response(JSON.stringify({ data: [{ id: 'm1' }, { id: 'm2' }] }), { status: 200 })
				)
			)
		);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('resolveModel returns a language model for an enabled provider+model', async () => {
		const { db, providers, models, registry } = await loadModules();
		const p = providers.createProvider(db, { name: 'A', type: 'anthropic', apiKey: 'sk' });
		models.createModel(db, { providerId: p.id, modelId: 'claude-test' });
		const model = registry.resolveModel(
			{ providerId: p.id, modelId: 'claude-test' },
			{ tainted: false }
		);
		expect((model as { modelId: string }).modelId).toBe('claude-test');
	});

	it('resolveModel throws for disabled providers and unknown models', async () => {
		const { db, providers, models, registry } = await loadModules();
		const p = providers.createProvider(db, { name: 'A', type: 'anthropic' });
		models.createModel(db, { providerId: p.id, modelId: 'x' });
		providers.updateProvider(db, p.id, { enabled: false });
		expect(() =>
			registry.resolveModel({ providerId: p.id, modelId: 'x' }, { tainted: false })
		).toThrow(registry.ModelUnavailableError);
		providers.updateProvider(db, p.id, { enabled: true });
		expect(() =>
			registry.resolveModel({ providerId: p.id, modelId: 'nope' }, { tainted: false })
		).toThrow(registry.ModelUnavailableError);
	});

	it('roleModel resolves the enabled default for a role', async () => {
		const { db, providers, models, registry } = await loadModules();
		expect(() => registry.roleModel('chat', { tainted: false })).toThrow(
			registry.ModelUnavailableError
		);
		const p = providers.createProvider(db, { name: 'A', type: 'anthropic' });
		const m = models.createModel(db, { providerId: p.id, modelId: 'chatty' });
		models.setRoleDefault(db, 'chat', m.id);
		expect((registry.roleModel('chat', { tainted: false }) as { modelId: string }).modelId).toBe(
			'chatty'
		);
	});

	it('listModelsGrouped groups enabled models under enabled providers', async () => {
		const { db, providers, models, registry } = await loadModules();
		const p = providers.createProvider(db, { name: 'A', type: 'anthropic' });
		models.createModel(db, { providerId: p.id, modelId: 'on' });
		models.createModel(db, { providerId: p.id, modelId: 'off', enabled: false });
		const groups = registry.listModelsGrouped();
		expect(groups).toHaveLength(1);
		expect(groups[0].models.map((m) => m.modelId)).toEqual(['on']);
		providers.updateProvider(db, p.id, { enabled: false });
		expect(registry.listModelsGrouped()).toHaveLength(0);
	});

	it('fetchProviderModels probes openai-compatible /models with the decrypted key', async () => {
		const { db, providers, registry } = await loadModules();
		const p = providers.createProvider(db, {
			name: 'Local',
			type: 'openai-compatible',
			baseUrl: 'http://localhost:1234/v1',
			apiKey: 'sk-local'
		});
		const fetched = await registry.fetchProviderModels(p.id);
		expect(fetched.map((m) => m.id)).toEqual(['m1', 'm2']);
		const [url, init] = (fetch as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
		expect(url).toBe('http://localhost:1234/v1/models');
		expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-local');
	});

	it('fetchProviderModels reads Speaches tasks and voices', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () =>
				Response.json({
					data: [
						{
							id: 'speaches-ai/Kokoro-82M-v1.0-ONNX',
							task: 'text-to-speech',
							voices: [
								{ id: 'af_heart', name: 'af_heart', language: 'en-us' },
								{ id: 'am_adam', name: 'am_adam', language: 'en-us' }
							]
						},
						{ id: 'Systran/faster-whisper-small', task: 'automatic-speech-recognition', voices: [] }
					]
				})
			)
		);
		const { db, providers, registry } = await loadModules();
		const p = providers.createProvider(db, {
			name: 'Speaches',
			type: 'openai-compatible',
			baseUrl: 'http://localhost:8000/v1'
		});
		const [tts, stt] = await registry.fetchProviderModels(p.id);
		expect(tts.capabilities).toContain('speech');
		expect(tts.voices).toEqual(['af_heart', 'am_adam']);
		expect(stt.capabilities).toContain('transcription');
		expect(stt.voices).toBeUndefined();
	});

	it('fetchProviderModels parses OpenRouter-style pricing into USD per 1M tokens', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () =>
				Promise.resolve(
					new Response(
						JSON.stringify({
							data: [
								{
									id: 'or-model',
									architecture: { input_modalities: ['text'], output_modalities: ['text'] },
									pricing: {
										prompt: '0.00000015',
										completion: '0.0000006',
										input_cache_read: '0.000000015',
										input_cache_write: '0.0000001875'
									},
									context_length: 128000
								},
								{
									id: 'image-model',
									architecture: { input_modalities: ['text'], output_modalities: ['image'] }
								},
								{
									id: 'vision-model',
									architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] }
								},
								{ id: 'free-model', pricing: { prompt: '0', completion: '0' } },
								{ id: 'plain-model' }
							]
						}),
						{ status: 200 }
					)
				)
			)
		);
		const { db, providers, registry } = await loadModules();
		const p = providers.createProvider(db, {
			name: 'OR',
			type: 'openai-compatible',
			baseUrl: 'https://openrouter.ai/api/v1',
			apiKey: 'sk-or'
		});
		const fetched = await registry.fetchProviderModels(p.id);
		expect(fetched).toEqual([
			{
				id: 'or-model',
				capabilities: ['chat', 'streaming'],
				priceInput: 0.15,
				priceOutput: 0.6,
				priceCacheRead: 0.015,
				priceCacheWrite: 0.1875,
				contextLength: 128000
			},
			{
				id: 'image-model',
				capabilities: ['chat', 'streaming', 'image'],
				priceInput: null,
				priceOutput: null,
				priceCacheRead: null,
				priceCacheWrite: null,
				contextLength: null
			},
			{
				id: 'vision-model',
				capabilities: ['chat', 'streaming', 'vision'],
				priceInput: null,
				priceOutput: null,
				priceCacheRead: null,
				priceCacheWrite: null,
				contextLength: null
			},
			{
				id: 'free-model',
				capabilities: ['chat', 'streaming'],
				priceInput: null,
				priceOutput: null,
				priceCacheRead: null,
				priceCacheWrite: null,
				contextLength: null
			},
			{
				id: 'plain-model',
				capabilities: ['chat', 'streaming'],
				priceInput: null,
				priceOutput: null,
				priceCacheRead: null,
				priceCacheWrite: null,
				contextLength: null
			}
		]);
	});

	it('openai-compatible models forward a JSON schema as a strict json_schema response format', async () => {
		const fetchMock = vi.fn(async () =>
			Response.json({
				id: 'c1',
				object: 'chat.completion',
				created: 0,
				model: 'local',
				choices: [
					{ index: 0, message: { role: 'assistant', content: '{}' }, finish_reason: 'stop' }
				]
			})
		);
		vi.stubGlobal('fetch', fetchMock);
		const { db, providers, models, registry } = await loadModules();
		const p = providers.createProvider(db, {
			name: 'Local',
			type: 'openai-compatible',
			baseUrl: 'http://localhost:1234/v1'
		});
		models.createModel(db, { providerId: p.id, modelId: 'local' });
		const model = registry.resolveModel({ providerId: p.id, modelId: 'local' }, { tainted: false });
		const schema = { type: 'object', properties: { name: { type: 'string' } } } as const;
		await (model as import('@ai-sdk/provider').LanguageModelV4).doGenerate({
			prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
			responseFormat: { type: 'json', schema, name: 'recipe' }
		});
		const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
		const body = JSON.parse(init.body as string);
		expect(body.response_format).toMatchObject({
			type: 'json_schema',
			json_schema: { name: 'recipe', schema }
		});
	});

	it('fetchProviderModels requires a key for anthropic', async () => {
		const { db, providers, registry } = await loadModules();
		const p = providers.createProvider(db, { name: 'A', type: 'anthropic' });
		await expect(registry.fetchProviderModels(p.id)).rejects.toThrow('requires an API key');
	});
});
