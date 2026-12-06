import type { DefinedFunction } from '@openuidev/lang-core';

/**
 * Calls a library function the way lang-core does after its lenient argument
 * check: any value may arrive, so tests pass wrong types on purpose.
 */
export const call = (f: DefinedFunction, args: Record<string, unknown> = {}): unknown =>
	f.fn(args as never);
