<script lang="ts">
	import Loader2Icon from '@lucide/svelte/icons/loader-2';
	import RotateCwIcon from '@lucide/svelte/icons/rotate-cw';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import { Button } from '$lib/components/ui/button/index.js';
	import SettingsRow from './SettingsRow.svelte';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import {
		bestThreshold,
		PRIVACY_TEST_CASES,
		summarize,
		topScore,
		type PrivacyTestReport,
		type PrivacyTestResult
	} from '$lib/privacy-self-test.js';

	let { model }: { model: string | null } = $props();

	let open = $state(false);
	let busy = $state(false);
	let report = $state<PrivacyTestReport | null>(null);
	let failure = $state<string | null>(null);
	/** The threshold the results are shown at; starts at the check's own. */
	let threshold = $state(0.6);
	let filter = $state<'wrong' | 'private' | 'harmless'>('wrong');

	async function run() {
		open = true;
		busy = true;
		failure = null;
		try {
			const res = await fetch('/api/settings/private-data/test', { method: 'POST' });
			const payload = (await res.json().catch(() => null)) as
				(PrivacyTestReport & { message?: string }) | null;
			if (!res.ok || !payload?.results) {
				throw new Error(payload?.message ?? `Request failed (${res.status})`);
			}
			report = payload;
			threshold = payload.threshold;
		} catch (e) {
			failure = e instanceof Error ? e.message : "Couldn't run the test.";
		}
		busy = false;
	}

	const results = $derived(report?.results ?? []);
	const summary = $derived(summarize(results, threshold));
	const best = $derived(report ? bestThreshold(results, report.threshold) : null);
	const labelOf = (name: string) => report?.questions.find((q) => q.name === name)?.label ?? name;
	const flagged = (r: PrivacyTestResult) => (topScore(r)?.score ?? -1) >= threshold;
	const wrong = (r: PrivacyTestResult) => !r.scores || flagged(r) !== r.private;
	const byLang = $derived(
		(['en', 'de'] as const).map((lang) => {
			const list = results.filter((r) => r.lang === lang);
			return { lang, right: list.filter((r) => !wrong(r)).length, total: list.length };
		})
	);
	const shown = $derived(
		results
			.filter((r) =>
				filter === 'wrong' ? wrong(r) : filter === 'private' ? r.private : !r.private
			)
			.sort((a, b) => (topScore(b)?.score ?? -1) - (topScore(a)?.score ?? -1))
	);
	const pct = (n: number) => `${Math.round(n * 100)}%`;
	const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
</script>

<SettingsRow
	label="Test the check"
	description={`Runs ${PRIVACY_TEST_CASES.length} made-up messages, half of them private, and shows what it catches and misses.`}
>
	<Button variant="outline" size="sm" disabled={busy} onclick={run}>
		{#if busy}<Loader2Icon
				class="animate-spin motion-reduce:animate-none"
				aria-hidden="true"
			/>{/if}
		Run test
	</Button>
</SettingsRow>

<Dialog.Root bind:open>
	<Dialog.Content
		class="flex max-h-[92dvh] flex-col gap-4 sm:max-h-[85dvh] sm:max-w-2xl md:max-w-3xl"
	>
		<Dialog.Header class="shrink-0">
			<Dialog.Title class="leading-normal font-semibold">Privacy check test</Dialog.Title>
			<Dialog.Description>
				{report?.model ?? model ?? 'Decisions model'} · {PRIVACY_TEST_CASES.length} messages
			</Dialog.Description>
		</Dialog.Header>

		<p class="sr-only" aria-live="polite">
			{busy
				? 'Running the test'
				: failure
					? `The test failed. ${failure}`
					: report
						? `Caught ${summary.caught} of ${summary.caught + summary.missed} private messages, ${plural(summary.falseAlarms, 'false alarm')}.`
						: ''}
		</p>

		{#if busy && !report}
			<div class="flex items-center gap-2.5 rounded-xl bg-muted/40 px-3 py-3 text-sm">
				<Loader2Icon
					class="size-4 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none"
					aria-hidden="true"
				/>
				Checking {PRIVACY_TEST_CASES.length} messages… This can take a minute.
			</div>
		{:else if failure && !report}
			<p
				class="flex items-start gap-2 rounded-xl bg-destructive/8 px-3 py-2.5 text-sm"
				role="alert"
			>
				<CircleAlertIcon class="mt-px size-4 shrink-0 text-destructive" aria-hidden="true" />
				<span>{failure}</span>
			</p>
		{:else if report}
			<div class="grid shrink-0 gap-2 sm:grid-cols-3" data-testid="privacy-test-summary">
				{#each [{ label: 'Private messages caught', value: `${summary.caught}/${summary.caught + summary.missed}`, hint: `${pct(summary.recall)} of private ones` }, { label: 'False alarms', value: `${summary.falseAlarms}/${summary.falseAlarms + summary.passed}`, hint: 'harmless messages flagged', title: `${pct(summary.precision)} of all flags were right.` }, { label: 'Overall score', value: pct(summary.f1), hint: byLang
							.map((l) => `${l.lang.toUpperCase()} ${l.right}/${l.total}`)
							.join(' · '), title: 'Balances catching private messages against false alarms (F1). High only when both are good.' }] as tile (tile.label)}
					<div
						class="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 rounded-xl border bg-muted/30 px-3 py-2 sm:flex sm:flex-col"
						title={'title' in tile ? tile.title : undefined}
					>
						<span class="text-xs text-muted-foreground">{tile.label}</span>
						<span
							class="text-lg font-semibold tabular-nums max-sm:col-start-2 max-sm:row-span-2 max-sm:row-start-1 max-sm:self-center"
							>{tile.value}</span
						>
						<span class="text-xs text-muted-foreground tabular-nums">{tile.hint}</span>
					</div>
				{/each}
			</div>

			<div class="flex shrink-0 flex-col gap-1.5 text-sm">
				<div class="flex items-center gap-3">
					<label for="privacy-test-threshold" class="shrink-0 font-medium">Threshold</label>
					<input
						id="privacy-test-threshold"
						type="range"
						min="0.05"
						max="0.95"
						step="0.01"
						bind:value={threshold}
						class="min-w-0 flex-1 accent-primary"
					/>
					<span class="w-10 text-right tabular-nums">{threshold.toFixed(2)}</span>
				</div>
				<p class="text-muted-foreground">
					The check uses {report.threshold}; moving this only previews other values.
					{#if best && Math.abs(best.threshold - threshold) > 0.005}
						<br />Best on these messages:
						<button
							type="button"
							class="font-medium text-foreground underline decoration-current/40 underline-offset-2 hover:decoration-current"
							onclick={() => (threshold = best.threshold)}
							>{best.threshold.toFixed(2)} (score {pct(best.f1)})</button
						>.
					{/if}
					{#if summary.failed > 0}
						<span class="text-destructive"
							>{plural(summary.failed, 'message')} failed to check.</span
						>
					{/if}
				</p>
			</div>

			<div class="grid shrink-0 grid-cols-3 gap-1.5 sm:flex" role="group" aria-label="Show">
				{#each [{ id: 'wrong', label: `Wrong (${results.filter(wrong).length})` }, { id: 'private', label: `Private (${results.filter((r) => r.private).length})` }, { id: 'harmless', label: `Harmless (${results.filter((r) => !r.private).length})` }] as const as tab (tab.id)}
					<Button
						variant={filter === tab.id ? 'secondary' : 'ghost'}
						size="sm"
						aria-pressed={filter === tab.id}
						onclick={() => (filter = tab.id)}>{tab.label}</Button
					>
				{/each}
			</div>

			<ul class="-mx-1 min-h-0 flex-1 overflow-y-auto px-1" aria-label="Messages">
				{#each shown as r (r.text)}
					{@const top = topScore(r)}
					{@const isWrong = wrong(r)}
					<li class="flex items-start gap-3 border-b py-2 text-sm last:border-b-0">
						<span
							class="mt-0.5 w-11 shrink-0 rounded-md px-1.5 py-0.5 text-center text-xs font-medium tabular-nums {isWrong
								? 'bg-destructive/12 text-destructive'
								: 'bg-success/12 text-success'}"
							title={r.scores
								? Object.entries(r.scores)
										.map(([q, s]) => `${labelOf(q)} ${s.toFixed(2)}`)
										.join(', ')
								: r.error}>{top ? top.score.toFixed(2) : 'error'}</span
						>
						<div class="flex min-w-0 flex-1 flex-col gap-0.5">
							<p class="break-words whitespace-pre-wrap">{r.text}</p>
							<p class="text-xs text-muted-foreground">
								{r.private ? 'Private' : 'Harmless'}, {labelOf(r.kind)} · {r.lang.toUpperCase()}
								{#if !r.scores}
									· {r.error}
								{:else if top && flagged(r)}
									· flagged as {labelOf(top.question)}{#if r.private && top.question !== r.kind}
										(expected {labelOf(r.kind)}){/if}
								{:else}
									· not flagged
								{/if}
							</p>
						</div>
					</li>
				{:else}
					<li class="py-6 text-center text-sm text-muted-foreground">
						Nothing here at this threshold.
					</li>
				{/each}
			</ul>

			<div class="flex shrink-0 items-center justify-between gap-2 text-xs text-muted-foreground">
				<span
					>Took {(report.durationMs / 1000).toFixed(1)} s. Only the Decisions model is tested.</span
				>
				<Button variant="ghost" size="sm" disabled={busy} onclick={run}>
					<RotateCwIcon
						class="size-3.5 {busy ? 'animate-spin motion-reduce:animate-none' : ''}"
						aria-hidden="true"
					/>
					Run again
				</Button>
			</div>
		{/if}
	</Dialog.Content>
</Dialog.Root>
