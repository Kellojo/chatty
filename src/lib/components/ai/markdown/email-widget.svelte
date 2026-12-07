<script lang="ts">
	import MailIcon from '@lucide/svelte/icons/mail';
	import CheckIcon from '@lucide/svelte/icons/check';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import CopyIcon from '@lucide/svelte/icons/copy';
	import ReplyIcon from '@lucide/svelte/icons/reply';
	import PaperclipIcon from '@lucide/svelte/icons/paperclip';
	import SendIcon from '@lucide/svelte/icons/send';
	import StarIcon from '@lucide/svelte/icons/star';
	import WidgetCard from './widget-card.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { cn } from '$lib/utils.js';
	import { daysBetween } from './mealplan-payload.js';
	import type { Moment } from './events-payload.js';
	import {
		displayName,
		emailText,
		mailtoHref,
		replyHref,
		parseEmails,
		type Address,
		type EmailItem
	} from './email-payload.js';

	/**
	 * An email the assistant drafted, or messages from a mail tool. Payload:
	 * `{ title?, emails: [{ subject?, from?, to?, cc?, bcc?, date?, body?,
	 * unread?, starred?, attachments?, draft? }] }` or a bare array. One email is
	 * shown whole, like an open message; several as an inbox whose rows expand.
	 * A draft offers "Open in mail app" (a `mailto:` link) and Copy: sending
	 * stays with the person.
	 */
	type Props = {
		code: string;
		isIncomplete: boolean;
		/** Overrides for tests; default to the current time and the browser's zone. */
		now?: number;
		viewerTimeZone?: string;
	};

	let { code, isIncomplete, now, viewerTimeZone }: Props = $props();

	const data = $derived(isIncomplete ? null : parseEmails(code, viewerTimeZone));
	const single = $derived(data?.emails.length === 1 ? data.emails[0] : null);
	const today = $derived(
		new Intl.DateTimeFormat('en-CA', { timeZone: viewerTimeZone }).format(now ?? Date.now())
	);

	// ── Dates: a time today, a weekday this week, else a short date ─────────────
	const utc = (day: string) => new Date(`${day}T12:00:00Z`);
	const fmt = (opts: Intl.DateTimeFormatOptions) =>
		new Intl.DateTimeFormat(undefined, { ...opts, timeZone: 'UTC' });
	const weekday = fmt({ weekday: 'short' });
	const shortDate = fmt({ month: 'short', day: 'numeric' });
	const yearDate = fmt({ month: 'short', day: 'numeric', year: 'numeric' });
	const longDate = fmt({ weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
	const timeFmt = new Intl.DateTimeFormat(undefined, {
		hour: 'numeric',
		minute: '2-digit',
		timeZone: 'UTC'
	});
	const time = (hhmm: string) => timeFmt.format(new Date(`2000-01-01T${hhmm}:00Z`));

	function when(m: Moment): string {
		const d = daysBetween(m.date, today);
		if (d === 0) return m.time ? time(m.time) : 'Today';
		if (d === 1) return 'Yesterday';
		if (d > 1 && d < 7) return weekday.format(utc(m.date));
		return m.date.slice(0, 4) === today.slice(0, 4)
			? shortDate.format(utc(m.date))
			: yearDate.format(utc(m.date));
	}
	const fullWhen = (m: Moment) =>
		`${longDate.format(utc(m.date))}${m.time ? `, ${time(m.time)}` : ''}`;

	// ── People ───────────────────────────────────────────────────────────────
	const names = (list: Address[]) => list.map(displayName).join(', ');

	function initials(a: Address | null): string {
		const words = (a ? displayName(a) : '')
			.replace(/@.*/, '')
			.split(/[\s._-]+/)
			.filter(Boolean);
		return (
			words.length > 1 ? words[0][0] + words[words.length - 1][0] : (words[0] ?? '?').slice(0, 2)
		).toUpperCase();
	}

	/** A steady tint per sender, so the same person reads the same down the list. */
	const TINTS = [
		'bg-sky-500/15 text-sky-700 dark:bg-sky-400/20 dark:text-sky-200',
		'bg-violet-500/15 text-violet-700 dark:bg-violet-400/20 dark:text-violet-200',
		'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-200',
		'bg-amber-500/15 text-amber-800 dark:bg-amber-400/20 dark:text-amber-200',
		'bg-rose-500/15 text-rose-700 dark:bg-rose-400/20 dark:text-rose-200',
		'bg-teal-500/15 text-teal-700 dark:bg-teal-400/20 dark:text-teal-200'
	];
	function tint(a: Address | null): string {
		const key = a ? (a.email ?? a.name ?? '') : '';
		let h = 0;
		for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
		return TINTS[h % TINTS.length];
	}

	/** Who a row is about: the sender, or for a draft the people it goes to. */
	const party = (e: EmailItem): Address | null => (e.draft ? (e.to[0] ?? null) : e.from);
	const partyLabel = (e: EmailItem) =>
		e.draft
			? e.to.length
				? `To ${names(e.to)}`
				: 'No recipient'
			: e.from
				? displayName(e.from)
				: 'Unknown sender';

	/** A draft's `[Name]`-style gaps, marked so they aren't sent as written. */
	const GAP_RE = /(\[[^[\]\n]{1,40}\])/;
	const segments = (body: string) => body.split(GAP_RE);

	const preview = (e: EmailItem) => e.body?.replace(/\s+/g, ' ').slice(0, 200) ?? '';

	// ── Copy ─────────────────────────────────────────────────────────────────
	let copied = $state<string | null>(null);
	let copyTimer: ReturnType<typeof setTimeout> | undefined;
	async function copy(e: EmailItem) {
		try {
			await navigator.clipboard.writeText(emailText(e));
			copied = e.key;
			clearTimeout(copyTimer);
			copyTimer = setTimeout(() => (copied = null), 1600);
		} catch {
			// Clipboard unavailable (insecure context or denied): nothing to do.
		}
	}

	const allDrafts = $derived(!!data?.emails.length && data.emails.every((e) => e.draft));
	const title = $derived(
		data?.title ??
			(single ? (single.draft ? 'Email draft' : 'Email') : allDrafts ? 'Drafts' : 'Emails')
	);
	const subtitle = $derived.by(() => {
		if (!data) return null;
		if (single) return single.draft ? 'Not sent' : null;
		return data.unread ? `${data.unread} unread` : null;
	});
	const meta = $derived.by(() => {
		if (!data) return null;
		if (single) return single.date ? when(single.date) : null;
		const n = data.emails.length;
		return n
			? `${n} ${allDrafts ? (n === 1 ? 'draft' : 'drafts') : n === 1 ? 'message' : 'messages'}`
			: null;
	});
</script>

{#snippet field(label: string, list: Address[], addressOnly = false)}
	{#if list.length}
		<div class="flex min-w-0 gap-1.5 py-0.5">
			<dt class="shrink-0 text-muted-foreground">{label}</dt>
			<dd class="min-w-0 flex-1 [overflow-wrap:anywhere]">
				{#each list as a, i (i)}<span title={a.email ?? undefined}
						>{#if addressOnly && a.email}{a.email}{:else}{displayName(
								a
							)}{#if a.name && a.email}<span class="text-muted-foreground"
									>&#32;&lt;{a.email}&gt;</span
								>{/if}{/if}</span
					>{#if i < list.length - 1}<span class="text-muted-foreground">, </span>{/if}{/each}
			</dd>
		</div>
	{/if}
{/snippet}

{#snippet body(e: EmailItem)}
	{#if e.body}
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div
			tabindex="0"
			role="region"
			aria-label="Message"
			class="max-h-[32rem] overflow-y-auto rounded-sm text-sm leading-relaxed break-words whitespace-pre-wrap text-foreground/90 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
			data-email-body
		>
			{#if e.draft}{#each segments(e.body) as part, i (i)}{#if i % 2}<mark
							class="rounded bg-amber-400/25 px-0.5 text-foreground dark:bg-amber-300/20"
							title="Fill this in before sending">{part}</mark
						>{:else}{part}{/if}{/each}{:else}{e.body}{/if}
		</div>
	{/if}
	{#if e.attachments.length}
		<ul class="flex flex-wrap gap-1.5" aria-label="Attachments">
			{#each e.attachments as name, i (i)}
				<li
					class="flex max-w-full min-w-0 items-center gap-1.5 rounded-lg border border-border/60 bg-muted/40 px-2 py-1 text-xs"
				>
					<PaperclipIcon class="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
					<span class="truncate" title={name}>{name}</span>
				</li>
			{/each}
		</ul>
	{/if}
{/snippet}

{#snippet actions(e: EmailItem)}
	{@const href = e.draft ? mailtoHref(e) : replyHref(e)}
	<div class="flex flex-wrap items-center gap-2">
		{#if href && e.draft}
			<Button size="sm" {href}>
				<SendIcon aria-hidden="true" />
				Open in mail app
			</Button>
		{:else if href}
			<Button size="sm" variant="outline" {href}>
				<ReplyIcon aria-hidden="true" />
				Reply
			</Button>
		{/if}
		<Button size="sm" variant="outline" onclick={() => copy(e)}>
			{#if copied === e.key}
				<CheckIcon aria-hidden="true" />
				Copied
			{:else}
				<CopyIcon aria-hidden="true" />
				Copy
			{/if}
		</Button>
	</div>
{/snippet}

<WidgetCard
	icon={MailIcon}
	status={data ? 'ready' : isIncomplete ? 'loading' : 'error'}
	skeletonClass="h-28"
	loadingLabel="Loading email…"
	errorLabel="Could not render this email"
	raw={code}
	{title}
	{subtitle}
	{meta}
	tileClass="bg-sky-500/10 text-sky-600 dark:bg-sky-400/15 dark:text-sky-300"
	class="flex flex-col"
>
	<span class="sr-only" aria-live="polite">{copied ? 'Copied to clipboard' : ''}</span>
	{#if !data}
		<!-- Loading and error: the card shows its own states. -->
	{:else if data.emails.length === 0}
		<div class="flex flex-col items-center gap-2 px-4 py-5 text-center">
			<span
				class="flex size-9 items-center justify-center rounded-full bg-sky-500/12 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300"
				aria-hidden="true"
			>
				<CheckIcon class="size-4" strokeWidth={2.5} />
			</span>
			<p class="text-sm text-muted-foreground">No messages.</p>
		</div>
	{:else if single}
		<!-- One email, open: headers like a mail app's, then the letter. -->
		<article
			class="flex min-w-0 flex-1 flex-col gap-3 px-4 py-3"
			aria-label={single.subject ?? 'Email'}
		>
			{#if single.from || single.to.length || single.cc.length || single.bcc.length}
				<dl class="flex flex-col border-b border-border/60 pb-2.5 text-[13px]">
					{#if single.from}{@render field('From', [single.from])}{/if}
					{@render field('To', single.to)}
					{@render field('Cc', single.cc)}
					{@render field('Bcc', single.bcc)}
				</dl>
			{/if}
			{#if single.subject}
				<h4 class="text-base leading-snug font-semibold text-pretty break-words">
					{single.subject}{#if single.starred}<StarIcon
							class="mb-0.5 ml-1.5 inline size-4 fill-amber-400 text-amber-400"
							aria-label="Starred"
						/>{/if}
				</h4>
			{/if}
			{@render body(single)}
			<div class="mt-auto border-t border-border/60 pt-3">{@render actions(single)}</div>
		</article>
	{:else}
		<!-- Several: an inbox. Each row opens in place to the whole message. -->
		<ul class="flex flex-col divide-y divide-border/60">
			{#each data.emails as e (e.key)}
				{@const who = party(e)}
				<li>
					<details class="group/mail open:bg-muted/30">
						<summary
							class="flex min-w-0 cursor-pointer list-none gap-3 px-4 py-2.5 select-none hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-inset [&::-webkit-details-marker]:hidden"
						>
							<span
								class={cn(
									'relative mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold',
									tint(who)
								)}
								aria-hidden="true"
							>
								{initials(who)}
								{#if e.unread}
									<span
										class="absolute -top-0.5 -left-0.5 size-2.5 rounded-full bg-sky-500 ring-2 ring-card dark:bg-sky-400"
									></span>
								{/if}
							</span>
							<span class="flex min-w-0 flex-1 flex-col">
								<span class="flex min-w-0 items-baseline gap-2">
									<span
										class={cn(
											'min-w-0 flex-1 truncate text-sm',
											e.unread ? 'font-semibold' : 'font-medium text-foreground/85'
										)}
									>
										{#if e.draft}<span
												class="mr-1.5 font-semibold text-amber-700 dark:text-amber-300">Draft</span
											>{/if}{partyLabel(e)}
									</span>
									{#if e.starred}
										<StarIcon
											class="size-3.5 shrink-0 self-center fill-amber-400 text-amber-400"
											aria-label="Starred"
										/>
									{/if}
									{#if e.attachments.length}
										<PaperclipIcon
											class="size-3.5 shrink-0 self-center text-muted-foreground"
											aria-label="Has attachments"
										/>
									{/if}
									{#if e.date}
										<time
											class={cn(
												'shrink-0 text-xs tabular-nums',
												e.unread
													? 'font-medium text-sky-700 dark:text-sky-300'
													: 'text-muted-foreground'
											)}
											datetime={e.date.time ? `${e.date.date}T${e.date.time}` : e.date.date}
											title={fullWhen(e.date)}>{when(e.date)}</time
										>
									{/if}
								</span>
								<span
									class={cn(
										'truncate text-[13px] group-open/mail:font-semibold group-open/mail:whitespace-normal',
										e.unread ? 'font-medium text-foreground' : 'text-foreground/80'
									)}>{e.subject ?? '(no subject)'}</span
								>
								<span
									class="truncate text-xs text-muted-foreground group-open/mail:hidden"
									aria-hidden={!preview(e)}>{preview(e)}</span
								>
							</span>
							{#if e.unread}<span class="sr-only">Unread</span>{/if}
							<ChevronDownIcon
								class="mt-1 size-4 shrink-0 self-start text-muted-foreground/70 transition-transform group-open/mail:rotate-180 motion-reduce:transition-none"
								aria-hidden="true"
							/>
						</summary>
						<div
							class="mr-4 ml-15 flex min-w-0 flex-col gap-2.5 border-t border-border/50 pt-2.5 pb-3"
						>
							{#if e.to.length || e.cc.length || e.bcc.length || (e.draft && e.from)}
								<dl class="flex flex-col text-[13px]">
									{#if e.draft && e.from}{@render field('From', [e.from])}{/if}
									{@render field('To', e.to, e.draft)}
									{@render field('Cc', e.cc)}
									{@render field('Bcc', e.bcc)}
								</dl>
							{/if}
							{@render body(e)}
							{@render actions(e)}
						</div>
					</details>
				</li>
			{/each}
		</ul>
	{/if}
</WidgetCard>
