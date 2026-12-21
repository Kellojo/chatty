import { AsyncLocalStorage } from 'node:async_hooks';
import type { SandboxHostFactory } from './sandboxHost.js';

/**
 * What a builtin MCP tool's handler can learn about the model's tool call it runs
 * for. Builtin servers run in-process (an in-memory transport), so the context set
 * around a tool's execute reaches their handlers; the MCP request itself carries
 * neither. Undefined in external servers and outside a model's tool call.
 */
interface CallStore {
	toolCallId?: string;
	/** Lets code_exec scripts call the turn's other tools (see sandboxHost.ts). */
	sandboxHost?: SandboxHostFactory;
}

const storage = new AsyncLocalStorage<CallStore>();

export function runInToolCall<T>(toolCallId: string | undefined, fn: () => T): T {
	// Keeps what an outer caller set (e.g. the sandbox host around code_exec).
	return toolCallId ? storage.run({ ...storage.getStore(), toolCallId }, fn) : fn();
}

export function currentToolCallId(): string | undefined {
	return storage.getStore()?.toolCallId;
}

export function runWithSandboxHost<T>(factory: SandboxHostFactory, fn: () => T): T {
	return storage.run({ ...storage.getStore(), sandboxHost: factory }, fn);
}

export function currentSandboxHost(): SandboxHostFactory | undefined {
	return storage.getStore()?.sandboxHost;
}

/**
 * Runs `fn` outside any tool call's context. isolated-vm keeps the async context that
 * was active when it was first used and resumes later callers in it, so sandbox work
 * runs here, with nothing to leak, after the handler has read what it needs.
 */
export function runOutsideToolCall<T>(fn: () => T): T {
	return storage.exit(fn);
}
