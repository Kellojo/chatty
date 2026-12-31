const COUNT_UNITS = [
	{ value: 1e12, suffix: 'T' },
	{ value: 1e9, suffix: 'B' },
	{ value: 1e6, suffix: 'M' },
	{ value: 1e3, suffix: 'k' }
] as const;

/**
 * `formatCount` split into a number and its unit suffix (`1.5` + `k`), so animated
 * displays can tween the number and keep the same lowercase units as everywhere else.
 */
export function countParts(n: number): { value: number; suffix: string } {
	const sign = n < 0 ? -1 : 1;
	const abs = Math.abs(n);
	if (Math.round(abs) < 1000) return { value: sign * Math.round(abs), suffix: '' };
	// Pick the unit after rounding so 999_950 becomes "1M", not "1000k".
	for (let i = COUNT_UNITS.length - 1; i >= 0; i--) {
		const unit = COUNT_UNITS[i];
		const rounded = Math.round((abs / unit.value) * 10) / 10;
		if (rounded < 1000 || i === 0) return { value: sign * rounded, suffix: unit.suffix };
	}
	return { value: n, suffix: '' };
}

/** Compact count: 843, 1.5k, 2.5M, 3.1B, 1.2T (one decimal, trailing .0 dropped). */
export function formatCount(n: number): string {
	if (!Number.isFinite(n)) return '—';
	const { value, suffix } = countParts(n);
	return `${value}${suffix}`;
}

/** Share as a whole percent: any nonzero part counts as at least 1%. Returns a 0–1 fraction. */
export function shareOf(part: number, whole: number): number {
	if (whole === 0 || part === 0) return 0;
	return Math.max(1, Math.round((part / whole) * 100)) / 100;
}

/** `formatCount` for a chart axis of whole things: fractional ticks ("1.5 calls") stay unlabelled. */
export function formatWholeCountTick(n: number): string {
	return Number.isInteger(n) ? formatCount(n) : '';
}

/** Precise cost of a single call: "$0", "$0.00042", "$1.23". */
export function formatCost(usd: number | null): string {
	if (usd == null) return '—';
	if (usd === 0) return '$0';
	if (usd < 0.01) return `$${usd.toFixed(5)}`;
	return `$${usd.toFixed(2)}`;
}

/** Aggregate money (totals, charts, tables): "$0", "<$0.01", "$12.34", "$1,234.56". */
export function formatSpend(usd: number | null): string {
	if (usd == null || !Number.isFinite(usd)) return '—';
	if (usd === 0) return '$0';
	const sign = usd < 0 ? '-' : '';
	const abs = Math.abs(usd);
	if (abs < 0.01) return `${sign}<$0.01`;
	return `${sign}$${abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Short money for chart axes: "$0", "$0.5", "$2.25", "$200", "$1.2k". */
export function formatSpendCompact(usd: number): string {
	if (!Number.isFinite(usd)) return '—';
	const sign = usd < 0 ? '-' : '';
	const abs = Math.abs(usd);
	if (abs >= 1000) return `${sign}$${formatCount(abs)}`;
	if (abs >= 10 || Number.isInteger(abs)) return `${sign}$${Math.round(abs)}`;
	return `${sign}$${Number(abs.toFixed(2))}`;
}

export function formatLatency(ms: number | null): string {
	if (ms == null) return '—';
	if (ms < 1000) return `${Math.round(ms)} ms`;
	const s = ms / 1000;
	if (s < 60) return `${s.toFixed(1)} s`;
	const m = Math.floor(s / 60);
	const remS = Math.round(s % 60);
	return remS > 0 ? `${m}m ${remS}s` : `${m}m`;
}

export function formatTokens(input: number | null, output: number | null): string {
	if (input === null && output === null) return '—';
	return `${input === null ? '—' : input.toLocaleString()} / ${output === null ? '—' : output.toLocaleString()}`;
}

export function formatToken(n: number | null): string {
	return n == null ? '—' : n.toLocaleString();
}

export function formatDurationMs(ms: number | null): string {
	if (ms == null) return '—';
	const s = ms / 1000;
	if (s < 60) return `${s.toFixed(1)}s`;
	const m = Math.floor(s / 60);
	const remS = Math.round(s % 60);
	return remS > 0 ? `${m}m ${remS}s` : `${m}m`;
}

export function formatUsdPerMillion(value: number): string {
	return `$${Number(value.toPrecision(6))}`;
}

/**
 * `formatElapsed` as parts, so live timers can animate each one: `42s` is one part,
 * `4m 05s` and `1h 12m` are two, and every part after the first is zero-padded.
 * `coarse` drops the seconds after the first minute (`4m`), for glanceable lists.
 */
export function elapsedParts(
	ms: number,
	{ coarse = false }: { coarse?: boolean } = {}
): { value: number; unit: 'h' | 'm' | 's' }[] {
	const total = Math.max(0, Math.floor(ms / 1000));
	if (total < 60) return [{ value: total, unit: 's' }];
	const m = Math.floor(total / 60);
	if (m < 60 && coarse) return [{ value: m, unit: 'm' }];
	if (m < 60)
		return [
			{ value: m, unit: 'm' },
			{ value: total % 60, unit: 's' }
		];
	return [
		{ value: Math.floor(m / 60), unit: 'h' },
		{ value: m % 60, unit: 'm' }
	];
}

/** Compact running time for live timers: `42s`, `4m 05s` (`4m` when coarse), `1h 12m`. */
export function formatElapsed(ms: number, options: { coarse?: boolean } = {}): string {
	return elapsedParts(ms, options)
		.map((p, i) => `${i ? String(p.value).padStart(2, '0') : p.value}${p.unit}`)
		.join(' ');
}

/** Compact age for list rows: `<1m`, `5m`, `3h`, `2d`, `3w`, `4mo`, `1y`. */
export function formatAge(ms: number): string {
	const minutes = Math.floor(Math.max(0, ms) / 60_000);
	if (minutes < 1) return '<1m';
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours}h`;
	const days = Math.floor(hours / 24);
	if (days < 7) return `${days}d`;
	if (days < 30) return `${Math.floor(days / 7)}w`;
	if (days < 365) return `${Math.floor(days / 30)}mo`;
	return `${Math.floor(days / 365)}y`;
}

/**
 * When a list row last changed, as a mail app shows it: the time today
 * (`7:02`, or `7:02 AM` where clocks have 12 hours), the weekday within the last week (`Thu`), else the date (`Dec 3`,
 * with the year once it's another year's).
 */
export function formatListTime(at: number, now = Date.now()): string {
	const date = new Date(at);
	const today = new Date(now);
	const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
	if (at >= startOfToday) {
		return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
	}
	if (at >= startOfToday - 6 * 86_400_000) {
		return date.toLocaleDateString(undefined, { weekday: 'short' });
	}
	return date.toLocaleDateString(undefined, {
		month: 'short',
		day: 'numeric',
		...(date.getFullYear() !== today.getFullYear() && { year: 'numeric' })
	});
}

/** File size: 512 B, 48 KB, 3.2 MB, 1.5 GB. */
export function formatBytes(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
	if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
	return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

/** How long something has been running: `<1m`, `12m`, `5h 3m`, `12d 4h`. */
export function formatUptime(ms: number): string {
	const minutes = Math.floor(Math.max(0, ms) / 60_000);
	if (minutes < 1) return '<1m';
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours}h ${minutes % 60}m`;
	return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}
