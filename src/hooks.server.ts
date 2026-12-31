import { sequence, type Handle } from '@sveltejs/kit/hooks';
import { compressHandle } from '$lib/server/compress.js';
import { avatarCspHandle } from '$lib/server/avatarCsp.js';
import { bodyLimitHandle } from '$lib/server/bodyLimit.js';
import { csrfHandle } from '$lib/server/csrf.js';
import { building, dev } from '$app/env';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import { auth } from '$lib/server/auth/index.js';
import { seedBuiltinAgent, seedMemoryCleanupAgent } from '$lib/server/agents/builtin.js';
import { startAgentEventDispatcher } from '$lib/server/agents/events.js';
import { startAgentScheduler } from '$lib/server/agents/scheduler.js';
import { startCodingProposalReporter } from '$lib/server/chat/coding-proposals.js';
import { startMessageQueueDispatcher } from '$lib/server/chat/queue.js';
import { getDb } from '$lib/server/db/index.js';
import { failRunningAgentRuns } from '$lib/server/db/repo/agent-runs.js';
import { finalizeInterruptedMessages } from '$lib/server/db/repo/messages.js';
import { backfillWidgetUsage } from '$lib/server/db/repo/widget-usage.js';
import { failRunningProxyRequests } from '$lib/server/db/repo/proxy-requests.js';
import { startDailyJobs, startHourlyJobs, startSnoozeWaker } from '$lib/server/jobs.js';
import { createLogger } from '$lib/server/logger.js';
import { reconcileMemoryFts } from '$lib/server/memory/fts.js';
import { startPushDispatcher } from '$lib/server/push/dispatcher.js';
import { registerShutdownHandlers } from '$lib/server/shutdown.js';
import { seedDefaultSkills } from '$lib/server/skills/defaults.js';
import { startDraftStarter } from '$lib/server/t3/draft-starter.js';
import { startCodingEnvironmentSync } from '$lib/server/t3/sync.js';
import { resumeCodingTasks } from '$lib/server/t3/tasks.js';
import { warmUpPages } from '$lib/server/warmup.js';

const log = createLogger('server');

// The dev server re-evaluates this module whenever a server module it imports
// changes. The startup cleanup must run once per process only: a rerun would
// fail agent runs and replies that are live right now, and it rescans the
// messages table each time.
const startup = globalThis as { __chattyStartupCleanupDone?: boolean };

if (!building && !startup.__chattyStartupCleanupDone) {
	startup.__chattyStartupCleanupDone = true;
	try {
		seedBuiltinAgent(getDb());
		seedMemoryCleanupAgent(getDb());
		const interrupted = failRunningAgentRuns(getDb());
		if (interrupted > 0) {
			log.warn(`Marked ${interrupted} interrupted agent run(s) as failed`);
		}
		const interruptedProxy = failRunningProxyRequests(getDb());
		if (interruptedProxy > 0) {
			log.warn(`Marked ${interruptedProxy} interrupted proxy request(s) as failed`);
		}
		const interruptedMessages = finalizeInterruptedMessages(getDb());
		if (interruptedMessages > 0) {
			log.warn(`Settled ${interruptedMessages} interrupted message(s)`);
		}
	} catch (e) {
		log.error('Failed to seed builtin agent or clean up runs:', {
			message: e instanceof Error ? e.message : String(e)
		});
	}
	setTimeout(async () => {
		try {
			const { upserted, removed } = await reconcileMemoryFts(getDb());
			if (upserted > 0 || removed > 0) {
				log.info(`Memory index reconciled: ${upserted} upserted, ${removed} removed`);
			}
		} catch (e) {
			log.error('Failed to reconcile memory FTS:', {
				message: e instanceof Error ? e.message : String(e)
			});
		}
	}, 0);
	// Counts widgets in replies saved before usage was recorded, a batch per tick.
	const backfillWidgets = () => {
		try {
			if (backfillWidgetUsage(getDb()) > 0) setTimeout(backfillWidgets, 50);
		} catch (e) {
			log.error('Failed to backfill widget usage:', {
				message: e instanceof Error ? e.message : String(e)
			});
		}
	};
	setTimeout(backfillWidgets, 0);
	seedDefaultSkills().catch((e) => {
		log.error('Failed to seed default skills:', {
			message: e instanceof Error ? e.message : String(e)
		});
	});
}

if (!building) {
	startAgentEventDispatcher();
	startPushDispatcher();
	startMessageQueueDispatcher();
	startCodingProposalReporter();
	startAgentScheduler(getDb());
	startDailyJobs(getDb());
	startHourlyJobs(getDb());
	startSnoozeWaker(getDb());
	startCodingEnvironmentSync(getDb());
	resumeCodingTasks(getDb());
	startDraftStarter(getDb());
	registerShutdownHandlers();
	if (!dev) void warmUpPages();
}

const authRoutes: Handle = ({ event, resolve }) =>
	svelteKitHandler({ event, resolve, auth, building });

const sessionHandle: Handle = async ({ event, resolve }) => {
	const session = await auth.api.getSession({ headers: event.request.headers });
	event.locals.session = session?.session ?? null;
	event.locals.user = session?.user ?? null;
	return resolve(event);
};

export const handle: Handle = sequence(
	compressHandle,
	csrfHandle,
	bodyLimitHandle,
	authRoutes,
	sessionHandle,
	avatarCspHandle
);
