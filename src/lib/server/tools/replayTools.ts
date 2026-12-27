import { getToolName, isToolUIPart, type Tool, type UIMessage } from 'ai';

/** What a tool's `toModelOutput` returns (the SDK doesn't export the type from `ai`). */
type ToolResultOutput = Awaited<ReturnType<NonNullable<Tool['toModelOutput']>>>;

/**
 * Tool definitions for `convertToModelMessages`, so earlier tool results replay
 * exactly as the model saw them when they were produced. The SDK formats a
 * result with its tool's `toModelOutput`; without the tool it falls back to the
 * raw output as JSON. For MCP tools that is the whole `CallToolResult`
 * (`structuredContent` and `isError` included) instead of its content parts,
 * which changes the prompt prefix (no prompt-cache hit from that point on) and
 * can double the result's tokens.
 */

/**
 * Copy of `mcpToModelOutput` from `@ai-sdk/mcp` (2.0.122), which is not exported:
 * a tool result's content parts, images as files. The spec pins the package
 * version, so a bump makes the test fail until this copy is compared again.
 */
export function mcpResultToModelOutput({ output }: { output: unknown }): ToolResultOutput {
	if (typeof output === 'string') return { type: 'text', value: output };
	if (output == null || typeof output !== 'object') {
		return { type: 'json', value: (output ?? null) as never };
	}
	if ('isError' in output && output.isError === true) {
		const error = mcpErrorToModelOutput(output);
		if (error) return error;
	}
	if (!('content' in output) || !Array.isArray(output.content)) {
		return { type: 'json', value: output as never };
	}
	return {
		type: 'content',
		value: (output.content as Record<string, unknown>[]).map((part) => {
			if (part.type === 'text' && 'text' in part) {
				return { type: 'text' as const, text: part.text as string };
			}
			if (part.type === 'image' && 'data' in part && 'mimeType' in part) {
				return {
					type: 'file' as const,
					mediaType: part.mimeType as string,
					data: { type: 'data' as const, data: part.data as string }
				};
			}
			return { type: 'text' as const, text: JSON.stringify(part) };
		})
	};
}

/** Copy of `mcpErrorToModelOutput` from the same package: a failed result, or undefined when it isn't MCP's. */
function mcpErrorToModelOutput(output: object): ToolResultOutput | undefined {
	const { content, structuredContent, toolResult } = output as Record<string, unknown>;
	if (Array.isArray(content)) {
		const parts = content as ({ type?: unknown; text?: unknown } | null)[];
		if (parts.length > 0 && parts.every((p) => p?.type === 'text' && typeof p.text === 'string')) {
			return { type: 'error-text', value: parts.map((p) => p?.text).join('\n') };
		}
		return {
			type: 'error-json',
			value: (parts.length > 0 ? parts : (structuredContent ?? null)) as never
		};
	}
	const value = structuredContent !== undefined ? structuredContent : toolResult;
	return value === undefined ? undefined : { type: 'error-json', value: value as never };
}

/** `@ai-sdk/mcp` sets `metadata = { clientName, toolName, ... }` on its tools; the SDK stores it on the part. */
function isMcpMetadata(metadata: unknown): boolean {
	if (typeof metadata !== 'object' || metadata === null) return false;
	const m = metadata as { clientName?: unknown; toolName?: unknown };
	return typeof m.clientName === 'string' && typeof m.toolName === 'string';
}

function hasContentArray(output: unknown): boolean {
	return (
		typeof output === 'object' &&
		output !== null &&
		Array.isArray((output as { content?: unknown }).content)
	);
}

/**
 * Whether a finished result came from an MCP tool: its part says so, or (parts
 * saved before the SDK recorded tool metadata) its output is shaped like one.
 */
function isMcpResult(part: { toolMetadata?: unknown; output?: unknown }): boolean {
	if (part.toolMetadata !== undefined) return isMcpMetadata(part.toolMetadata);
	return hasContentArray(part.output);
}

/**
 * `tools` plus, for every MCP result in `history` whose tool is not among them
 * (server disabled or removed, private server hidden from this turn, allowlist
 * changed), a stand-in that only formats the result like the MCP tool did. The
 * stand-ins have no `execute` and are never sent to the model.
 */
export function replayHistoryTools(
	history: UIMessage[],
	tools: Record<string, Tool>
): Record<string, Tool> {
	const stubs: Record<string, Tool> = {};
	for (const message of history) {
		if (message.role !== 'assistant') continue;
		for (const part of message.parts) {
			if (!isToolUIPart(part) || part.state !== 'output-available') continue;
			const name = getToolName(part);
			if (Object.hasOwn(tools, name) || Object.hasOwn(stubs, name)) continue;
			if (!isMcpResult(part as { toolMetadata?: unknown; output?: unknown })) continue;
			stubs[name] = { toModelOutput: mcpResultToModelOutput } as unknown as Tool;
		}
	}
	return Object.keys(stubs).length === 0 ? tools : { ...stubs, ...tools };
}
