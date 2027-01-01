<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import type { McpSuggestion } from '$lib/mcp-suggestions.js';
	import type { McpServerInfo } from '$lib/types.js';
	import McpSuggestionIcon from './McpSuggestionIcon.svelte';
	import { startMcpSignIn } from './mcp-sign-in.js';

	let {
		open = $bindable(false),
		suggestion,
		isAdmin,
		onAdded
	}: {
		open: boolean;
		suggestion: McpSuggestion | null;
		isAdmin: boolean;
		/** Added without a sign-in step; the caller shows that it works. */
		onAdded: (server: McpServerInfo) => Promise<void>;
	} = $props();

	const ACCESS_LABELS = { personal: 'Only me', shared: 'Everyone' } as const;
	let access = $state<keyof typeof ACCESS_LABELS>('personal');
	let busy = $state(false);

	const host = $derived(suggestion ? new URL(suggestion.url).host : '');
	const needsAccount = $derived(suggestion?.auth === 'oauth');

	async function add() {
		if (!suggestion || busy) return;
		busy = true;
		try {
			const res = await fetch('/api/mcp-servers', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					name: suggestion.id,
					transport: 'http',
					url: suggestion.url,
					auth: needsAccount ? 'oauth' : 'token',
					...(isAdmin ? { personal: access === 'personal' } : {})
				})
			});
			const body = await res.json().catch(() => null);
			if (!res.ok) throw new Error(body?.message ?? `Couldn’t add ${suggestion.title}`);
			const server = body.server as McpServerInfo;
			if (needsAccount) await signIn(server, suggestion.title);
			else {
				open = false;
				await invalidateAll();
				await onAdded(server);
			}
		} catch (e) {
			toast.error(e instanceof Error ? e.message : String(e));
		} finally {
			busy = false;
		}
	}

	/** The server is added by now, so a failed sign-in only says where to try again. */
	async function signIn(server: McpServerInfo, title: string) {
		try {
			if ((await startMcpSignIn(server)) === 'redirecting') return;
			toast.success(`Connected to ${title}`);
		} catch (e) {
			toast.error(`${title} was added, but signing in failed`, {
				description: `${e instanceof Error ? e.message : String(e)} You can try again under Connected apps.`
			});
		}
		open = false;
		await invalidateAll();
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content>
		{#if suggestion}
			<Dialog.Header class="max-sm:pr-8">
				<Dialog.Title class="flex items-center gap-3"
					><McpSuggestionIcon id={suggestion.id} />Add {suggestion.title}?</Dialog.Title
				>
				<Dialog.Description class="text-pretty">{suggestion.description}</Dialog.Description>
			</Dialog.Header>
			<div class="flex flex-col gap-4">
				<p class="text-pretty text-muted-foreground">
					{#if needsAccount}
						You’ll sign in with your {suggestion.title} account next.
					{/if}
					What the assistant sends to its tools goes to
					<span class="font-medium wrap-break-word text-foreground">{host}</span>.
				</p>
				{#if isAdmin}
					<div class="flex flex-col gap-2">
						<Label for="mcp-suggestion-access">Who can use it</Label>
						<Select.Root type="single" bind:value={access}>
							<Select.Trigger id="mcp-suggestion-access" class="w-full"
								>{ACCESS_LABELS[access]}</Select.Trigger
							>
							<Select.Content>
								<Select.Item value="personal">{ACCESS_LABELS.personal}</Select.Item>
								<Select.Item value="shared">{ACCESS_LABELS.shared}</Select.Item>
							</Select.Content>
						</Select.Root>
						<p class="text-xs text-muted-foreground">
							{needsAccount && access === 'shared'
								? 'Everyone signs in with their own account. Can’t be changed later.'
								: 'Can’t be changed later.'}
						</p>
					</div>
				{/if}
			</div>
			<Dialog.Footer>
				<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
				<Button disabled={busy} onclick={add}
					>{busy ? 'Adding…' : needsAccount ? 'Add and sign in' : 'Add'}</Button
				>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>
