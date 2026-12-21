import { getContext, setContext } from 'svelte';
import { toast } from 'svelte-sonner';
import type { CodingModelChoice } from '$lib/coding-environments.js';

/**
 * The user's default model and effort for coding tasks, persisted as a user
 * setting so it holds on every environment and device. Null follows each
 * environment's own default.
 */
export class DefaultCodingModel {
	#current = $state.raw<CodingModelChoice | null>(null);
	/** Saves run one after another, so the last pick is the one that sticks. */
	#saving: Promise<void> = Promise.resolve();

	constructor(initial: CodingModelChoice | null) {
		this.#current = initial;
	}

	get current(): CodingModelChoice | null {
		return this.#current;
	}

	set = (choice: CodingModelChoice | null): void => {
		this.#current = choice;
		this.#saving = this.#saving.then(() => this.#save(choice));
	};

	async #save(choice: CodingModelChoice | null) {
		try {
			const res = await fetch('/api/user/settings', {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ codingDefaultModel: choice })
			});
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
		} catch {
			// The pick still applies to the task at hand.
			toast.error('Could not save your default coding model');
		}
	}
}

const KEY = Symbol('default-coding-model');

export function setDefaultCodingModel(value: DefaultCodingModel) {
	setContext(KEY, value);
}

export function getDefaultCodingModel(): DefaultCodingModel | undefined {
	return getContext<DefaultCodingModel | undefined>(KEY);
}
