<script lang="ts">
	import { untrack } from 'svelte';
	import PauseIcon from '@lucide/svelte/icons/pause';
	import PlayIcon from '@lucide/svelte/icons/play';
	import RotateCcwIcon from '@lucide/svelte/icons/rotate-ccw';
	import { Button } from '$lib/components/ui/button/index.js';
	import { getOpenUIRuntime, resolveField, type OpenUIComponentProps } from '../../context.js';
	import { GHOST } from '../controls.js';
	import { num, str } from '../values.js';

	let { props, node }: OpenUIComponentProps<{ seconds?: unknown; label?: unknown }> = $props();

	const runtime = getOpenUIRuntime();
	const field = $derived(resolveField<number | null>(runtime, node, props.seconds));
	const left = $derived(Math.max(0, Math.floor(num(Number(field.value)) ?? 0)));
	const label = $derived(str(props.label));

	let running = $state(false);
	/**
	 * The seconds this countdown started from: what the bar measures against and
	 * Reset goes back to. Null while idle (never started, reset, or set anew).
	 */
	let total = $state<number | null>(null);
	/** The seconds as this timer last wrote or saw them; anything else was set from outside. */
	let seen = untrack(() => left);
	/** What screen readers hear: changes of state, each whole minute, and the last ten seconds. */
	let announcement = $state('');

	const done = $derived(left === 0 && total !== null);
	/** Time gone: an empty track until started, full when done. */
	const elapsed = $derived(total ? Math.min(1, Math.max(0, 1 - left / total)) : 0);

	function write(seconds: number) {
		seen = seconds;
		field.set(seconds);
	}

	// Seconds set from outside (a @Set, another control): a running countdown measures from
	// there; an idle or paused one starts over from it, so Start, the bar and Reset all agree.
	$effect(() => {
		const now = left;
		untrack(() => {
			if (now === seen) return;
			seen = now;
			if (running) total = now;
			else total = null;
		});
	});

	function clock(seconds: number): string {
		const h = Math.floor(seconds / 3600);
		const m = Math.floor((seconds % 3600) / 60);
		const s = seconds % 60;
		return `${h ? `${h}:` : ''}${h ? String(m).padStart(2, '0') : m}:${String(s).padStart(2, '0')}`;
	}

	function spoken(seconds: number): string {
		const m = Math.floor(seconds / 60);
		const s = seconds % 60;
		const parts = [];
		if (m) parts.push(`${m} minute${m === 1 ? '' : 's'}`);
		if (s || !m) parts.push(`${s} second${s === 1 ? '' : 's'}`);
		return parts.join(' ');
	}

	// Counts against the clock, not the ticks: a throttled background tab still ends on time.
	$effect(() => {
		if (!running) return;
		let shown = untrack(() => left);
		let deadline = Date.now() + shown * 1000;
		const id = setInterval(() => {
			// Set from outside since the last tick: count down from there.
			const current = left;
			if (current !== shown) deadline = Date.now() + current * 1000;
			const next = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
			if (next !== current) write(next);
			shown = next;
			if (next === 0) {
				running = false;
				announcement = 'Time’s up';
			} else if (next !== current && (next % 60 === 0 || next === 10)) {
				announcement = `${spoken(next)} left`;
			}
		}, 250);
		return () => clearInterval(id);
	});

	// Nothing runs while the program is still streaming.
	$effect(() => {
		if (runtime.streaming) running = false;
	});

	function toggle() {
		if (running) {
			running = false;
			announcement = `Paused at ${spoken(left)}`;
			return;
		}
		if (total === null) total = left;
		running = true;
		announcement = `Started, ${spoken(left)} left`;
	}

	function reset() {
		running = false;
		if (total !== null) write(total);
		announcement = total !== null ? `Reset to ${spoken(total)}` : '';
		total = null;
	}
</script>

<!-- As wide as its container. Its own surface, except inside a Card: one surface level, its
     controls part of the card's. -->
<div
	role="timer"
	aria-label={label ?? 'Timer'}
	data-state={done ? 'done' : running ? 'running' : 'idle'}
	class="flex w-full min-w-0 flex-col gap-3 rounded-2xl border border-border/60 bg-card p-4 text-card-foreground shadow-xs in-data-openui-card:rounded-none in-data-openui-card:border-0 in-data-openui-card:bg-transparent in-data-openui-card:p-0 in-data-openui-card:shadow-none"
>
	<div class="flex items-end justify-between gap-3">
		<div class="flex min-w-0 flex-col gap-0.5">
			{#if label}<span class="text-sm font-medium wrap-break-word text-muted-foreground"
					>{label}</span
				>{/if}
			<span
				class="text-4xl leading-none font-semibold tracking-tight tabular-nums {done
					? 'text-success-foreground'
					: 'text-foreground'}">{clock(left)}</span
			>
		</div>
		{#if done}<span class="text-sm font-medium text-success-foreground">Time’s up</span>{/if}
	</div>
	<div class="h-1.5 overflow-hidden rounded-full bg-foreground/20" aria-hidden="true">
		<div
			class="h-full rounded-full transition-[width] duration-300 ease-linear motion-reduce:transition-none {done
				? 'bg-success'
				: 'bg-primary'}"
			style="width: {elapsed * 100}%"
		></div>
	</div>
	<div class="flex gap-2">
		<Button size="sm" disabled={runtime.streaming || left === 0} onclick={toggle}>
			{#if running}<PauseIcon aria-hidden="true" />Pause{:else}<PlayIcon
					aria-hidden="true"
				/>{total === null || left === 0 ? 'Start' : 'Resume'}{/if}
		</Button>
		<Button
			size="sm"
			variant="ghost"
			class="{GHOST} text-foreground/80 hover:text-foreground disabled:opacity-50"
			disabled={runtime.streaming || total === null}
			onclick={reset}
		>
			<RotateCcwIcon aria-hidden="true" />Reset
		</Button>
	</div>
	<span class="sr-only" aria-live="polite" aria-atomic="true">{announcement}</span>
</div>
