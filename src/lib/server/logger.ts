import type { LoggedProblem } from '$lib/health.js';

type LogLevel = 'info' | 'warn' | 'error';

const MAX_PROBLEMS = 50;
const MAX_DATA_CHARS = 2000;
/** The latest warnings and errors, oldest first, for Settings → Health. Lost on restart. */
const problems: LoggedProblem[] = [];
let lastProblemId = 0;

/** The latest warnings and errors since the server started, newest first. */
export function recentProblems(): LoggedProblem[] {
	return problems.toReversed();
}

function write(level: LogLevel, module: string, message: string, data?: Record<string, unknown>) {
	const now = new Date();
	const ts = now.toISOString();
	const json = data ? JSON.stringify(data) : null;
	if (level !== 'info') {
		problems.push({
			id: ++lastProblemId,
			at: now.getTime(),
			level,
			module,
			message,
			data: json && json.length > MAX_DATA_CHARS ? `${json.slice(0, MAX_DATA_CHARS)}…` : json
		});
		if (problems.length > MAX_PROBLEMS) problems.shift();
	}
	const line = json
		? `[${ts}] [${level}] [${module}] ${message} ${json}`
		: `[${ts}] [${level}] [${module}] ${message}`;
	console[level](line);
}

export interface Logger {
	info(message: string, data?: Record<string, unknown>): void;
	warn(message: string, data?: Record<string, unknown>): void;
	error(message: string, data?: Record<string, unknown>): void;
}

export function createLogger(module: string): Logger {
	return {
		info: (msg, data) => write('info', module, msg, data),
		warn: (msg, data) => write('warn', module, msg, data),
		error: (msg, data) => write('error', module, msg, data)
	};
}
