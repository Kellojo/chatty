import { error } from '@sveltejs/kit';
import type { PreviewStreamEvent } from '$lib/coding-preview.js';
import { requireUser } from '$lib/server/auth/guards.js';
import {
	BrowserUnavailableError,
	openBrowserViewer,
	type BrowserViewer
} from '$lib/server/browser/sessions.js';
import { getDb } from '$lib/server/db/index.js';
import { getConversation } from '$lib/server/db/repo/conversations.js';
import type { RequestHandler } from './$types';

const MAX_TAB_ID_LENGTH = 64;

function dimension(value: string | null, fallback: number, max: number): number {
	const n = Number(value);
	return Number.isFinite(n) && n >= 100 ? Math.min(Math.round(n), max) : fallback;
}

/**
 * Streams one tab of this chat's browser as SSE, in the same format as the
 * coding preview: `frame` events carry base64 JPEGs, `state` events JSON
 * ({@link PreviewStreamEvent}), starting with `ready` and ending with `end`.
 * The next frame is only sent once this response has room for it.
 */
export const GET: RequestHandler = ({ locals, params, url, request }) => {
	const user = requireUser(locals);
	if (!getConversation(getDb(), user.id, params.id)) error(404, { message: 'Chat not found' });
	const tabId = url.searchParams.get('tab');
	if (!tabId || tabId.length > MAX_TAB_ID_LENGTH) error(400, { message: 'Missing tab' });
	const size = {
		maxWidth: dimension(url.searchParams.get('w'), 1280, 3840),
		maxHeight: dimension(url.searchParams.get('h'), 800, 2160)
	};

	const encoder = new TextEncoder();
	let viewer: BrowserViewer | null = null;
	let closed = false;
	let ackOwed = false;
	let heartbeat: ReturnType<typeof setInterval> | null = null;

	const stream = new ReadableStream<Uint8Array>(
		{
			start(controller) {
				const write = (chunk: string): boolean => {
					if (closed) return false;
					try {
						controller.enqueue(encoder.encode(chunk));
						return true;
					} catch {
						cleanup();
						return false;
					}
				};
				const state = (event: PreviewStreamEvent) =>
					write(`event: state\ndata: ${JSON.stringify(event)}\n\n`);
				const cleanup = () => {
					if (closed) return;
					closed = true;
					if (heartbeat) clearInterval(heartbeat);
					viewer?.close();
					try {
						controller.close();
					} catch {
						// already closed
					}
				};
				request.signal.addEventListener('abort', cleanup);
				heartbeat = setInterval(() => write(': ping\n\n'), 25_000);
				try {
					viewer = openBrowserViewer(params.id, user.id, tabId, size, {
						onFrame: (jpeg) => {
							if (!write(`event: frame\ndata: ${jpeg.toString('base64')}\n\n`)) return;
							if ((controller.desiredSize ?? 0) > 0) viewer?.ack();
							else ackOwed = true;
						},
						onEvent: (event) => {
							state(event);
							if (event.type === 'end') cleanup();
						}
					});
				} catch (e) {
					const message =
						e instanceof BrowserUnavailableError ? e.message : 'Could not open the browser preview';
					state({ type: 'end', reason: 'gone', message });
					cleanup();
				}
			},
			pull() {
				if (!ackOwed) return;
				ackOwed = false;
				viewer?.ack();
			},
			cancel() {
				closed = true;
				if (heartbeat) clearInterval(heartbeat);
				viewer?.close();
			}
		},
		new CountQueuingStrategy({ highWaterMark: 4 })
	);

	return new Response(stream, {
		headers: {
			'content-type': 'text/event-stream',
			'cache-control': 'no-cache',
			'x-accel-buffering': 'no'
		}
	});
};
