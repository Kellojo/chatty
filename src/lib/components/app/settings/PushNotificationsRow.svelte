<script lang="ts">
	// Turns Web Push on or off for this device and sends a test through the
	// server, so you can check it reaches a closed app or a locked phone.
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import SettingsRow from './SettingsRow.svelte';
	import {
		currentPushSubscription,
		disablePush,
		enablePush,
		pushSupport,
		sendTestPush,
		syncPushSubscription,
		type PushSupport
	} from '$lib/notifications/push.js';

	let {
		enabled = $bindable(false),
		ready = $bindable(false),
		unavailable = $bindable(false)
	}: {
		/** Push is on for this device (bindable, so the page can mention it). */
		enabled?: boolean;
		/** The state above has been read; false until then. */
		ready?: boolean;
		/** Push can't be turned on here (unsupported, needs install or HTTPS, or blocked). */
		unavailable?: boolean;
	} = $props();

	let support = $state<PushSupport>('supported');
	let blocked = $state(false);
	let busy = $state(false);
	let testing = $state(false);

	async function refresh() {
		support = pushSupport();
		blocked = typeof Notification !== 'undefined' && Notification.permission === 'denied';
		enabled =
			support === 'supported' &&
			!blocked &&
			(await currentPushSubscription()) !== null &&
			Notification.permission === 'granted';
		ready = true;
	}

	onMount(() => {
		void refresh();
		// Permission can change from the browser's site settings while we're open.
		const onFocus = () => void refresh();
		window.addEventListener('focus', onFocus);
		return () => window.removeEventListener('focus', onFocus);
	});

	async function setEnabled(next: boolean) {
		if (busy) return;
		busy = true;
		try {
			if (next) {
				await enablePush();
				enabled = true;
				// The page counts devices with push; let it see this one.
				void invalidateAll();
				toast.success('Push is on for this device.');
			} else {
				await disablePush();
				enabled = false;
				void invalidateAll();
			}
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Could not change push');
			await refresh();
		} finally {
			busy = false;
		}
	}

	async function test() {
		if (testing) return;
		testing = true;
		try {
			// Make sure the server still has this device before blaming the push service.
			await syncPushSubscription();
			await sendTestPush();
			toast.success('Test sent. It can take a few seconds to arrive.');
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Could not send a test');
		} finally {
			testing = false;
		}
	}

	const hint = $derived.by(() => {
		if (support === 'needs-install') {
			return 'On iPhone and iPad, push works only in the installed app: tap Share, then Add to Home Screen, and open Chatty from there.';
		}
		if (support === 'insecure') {
			return 'Push needs HTTPS. Open Chatty through an https:// address (for example Tailscale HTTPS).';
		}
		if (support === 'unsupported') return "This browser can't receive push notifications.";
		// The page's notice above this row says how to unblock push and pop-ups.
		if (blocked) return 'Blocked for this site.';
		return "Reaches you while Chatty is closed or you're away. Stops if you sign out or don't open it here for a week.";
	});
	$effect(() => {
		unavailable = support !== 'supported' || blocked;
	});
</script>

<!-- Under the text on phones, beside the switch from sm up. -->
{#snippet testButton(className: string)}
	{#if enabled}
		<Button
			variant="outline"
			size="sm"
			class={className}
			aria-label="Test push notification"
			title="Send a test push"
			onclick={test}
			disabled={testing}
		>
			{testing ? 'Sending…' : 'Test'}
		</Button>
	{/if}
{/snippet}

<SettingsRow label="Push notifications" for="pref-push">
	{#snippet description()}
		<span class={support !== 'supported' ? 'text-amber-700 dark:text-amber-400' : undefined}
			>{hint}</span
		>
		{@render testButton('mt-2 flex sm:hidden')}
	{/snippet}
	{@render testButton('max-sm:hidden')}
	<Switch
		id="pref-push"
		checked={enabled}
		disabled={!ready || busy || unavailable}
		onCheckedChange={setEnabled}
	/>
</SettingsRow>
