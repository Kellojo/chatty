import type { ProviderRow } from '../db/repo/providers.js';

/** A provider pointed at OpenRouter's API, which has extras beyond the OpenAI-compatible ones. */
export function isOpenRouter(provider: Pick<ProviderRow, 'type' | 'base_url'>): boolean {
	return (
		provider.type === 'openai-compatible' &&
		(provider.base_url ?? '').replace(/\/$/, '').endsWith('openrouter.ai/api/v1')
	);
}
