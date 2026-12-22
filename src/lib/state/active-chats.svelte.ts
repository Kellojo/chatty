import { SvelteMap } from 'svelte/reactivity';
import type { LazyChat } from './lazy-chat.svelte.js';

export const activeChats = new SvelteMap<string, LazyChat>();
