<script lang="ts">
	import { resolve } from '$app/paths';
	import { toast } from 'svelte-sonner';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import { fadeWhenScrollable } from '$lib/fade-when-scrollable.js';
	import type { McpServerInfo } from '$lib/types.js';
	import CopyValue from './CopyValue.svelte';

	let {
		open = $bindable(false),
		server,
		isAdmin,
		privateDataEnabled,
		publicAddressesOnly,
		oauth,
		onSaved
	}: {
		open: boolean;
		/** The server to edit; null adds one. */
		server: McpServerInfo | null;
		isAdmin: boolean;
		privateDataEnabled: boolean;
		publicAddressesOnly: boolean;
		/** What to register at an authorization server that needs Chatty set up by hand. */
		oauth: { clientMetadataUrl: string; redirectUrl: string };
		onSaved: () => Promise<void>;
	} = $props();

	type Transport = 'http' | 'sse' | 'stdio';
	const TRANSPORT_LABELS: Record<Transport, string> = {
		http: 'HTTP',
		sse: 'SSE',
		stdio: 'stdio (local command)'
	};
	type AuthMode = 'token' | 'oauth';
	const AUTH_LABELS: Record<AuthMode, string> = {
		token: 'Token (or none)',
		oauth: 'OAuth (each user signs in)'
	};
	const ARGS_PLACEHOLDER = '-y\n@modelcontextprotocol/server-everything';
	const ACCESS_LABELS = { shared: 'Everyone', personal: 'Only me' } as const;

	let name = $state('');
	let transport = $state<Transport>('http');
	let url = $state('');
	let command = $state('');
	let args = $state('');
	let authMode = $state<AuthMode>('token');
	let token = $state('');
	let clientId = $state('');
	let clientSecret = $state('');
	let scope = $state('');
	let registrationOpen = $state(false);
	/** Admins: offer the new server only to themselves. Non-admins' servers always are. */
	let personal = $state(false);
	/** Its tools return private data: only chats on trusted models get them. */
	let isPrivate = $state(false);
	let busy = $state(false);

	const editing = $derived(server !== null);
	/** Shown while private data is on, or to turn off a server that is still private. */
	const showPrivate = $derived(privateDataEnabled || (server?.private ?? false));

	// Reset the form each time the dialog opens.
	let wasOpen = false;
	$effect(() => {
		if (open && !wasOpen) init();
		wasOpen = open;
	});

	function init() {
		name = server?.name ?? '';
		transport =
			server?.transport === 'sse' || server?.transport === 'stdio' ? server.transport : 'http';
		url = server?.url ?? '';
		command = server?.command ?? '';
		args = server?.args.join('\n') ?? '';
		authMode = server?.auth ?? 'token';
		token = '';
		clientId = server?.oauthClientId ?? '';
		clientSecret = '';
		scope = server?.oauthScope ?? '';
		registrationOpen = !!server?.oauthClientId;
		personal = false;
		isPrivate = server?.private ?? false;
	}

	/** Request fields for the authentication; secrets left empty while editing are kept. */
	function authBody(): Record<string, unknown> {
		if (authMode === 'token') {
			return { auth: 'token', ...(token || !editing ? { token: token || null } : {}) };
		}
		// Without a client ID Chatty registers itself: drop any hand-registered client.
		if (!clientId.trim()) {
			return {
				auth: 'oauth',
				token: null,
				oauthClientId: null,
				oauthClientSecret: null,
				oauthScope: null
			};
		}
		return {
			auth: 'oauth',
			token: null,
			oauthClientId: clientId.trim(),
			oauthScope: scope.trim() || null,
			...(clientSecret || !editing ? { oauthClientSecret: clientSecret || null } : {})
		};
	}

	function connectionBody(): Record<string, unknown> {
		if (transport !== 'stdio') return { transport, url, ...authBody() };
		// One argument per line; blank lines are ignored.
		const lines = args.split('\n').map((line) => line.trim());
		return { transport, command, args: lines.filter((line) => line.length > 0) };
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		busy = true;
		try {
			const body = {
				name,
				...connectionBody(),
				...(server
					? { private: isPrivate }
					: { ...(isAdmin ? { personal } : {}), ...(isPrivate ? { private: true } : {}) })
			};
			const res = await fetch(server ? `/api/mcp-servers/${server.id}` : '/api/mcp-servers', {
				method: server ? 'PATCH' : 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(body)
			});
			if (!res.ok) {
				const payload = (await res.json().catch(() => null)) as { message?: string } | null;
				throw new Error(payload?.message ?? `Request failed (${res.status})`);
			}
			toast.success(server ? 'Server updated' : `Server "${name}" added`);
			open = false;
			await onSaved();
		} catch (e) {
			toast.error(e instanceof Error ? e.message : `Failed to ${server ? 'update' : 'add'} server`);
		} finally {
			busy = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<!-- Tall with OAuth settings: scroll inside rather than off screen. -->
	<Dialog.Content class="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)]">
		<Dialog.Header class="max-sm:pr-8">
			<Dialog.Title>{server ? `Edit ${server.name}` : 'Add server'}</Dialog.Title>
			<Dialog.Description class="text-pretty">
				{#if server}
					Update the connection details for this MCP server.
				{:else if isAdmin}
					Connect a remote server over HTTP or SSE, or run a local command.
				{:else}
					Connect a remote server over HTTP or SSE. Only you can use it.
				{/if}
			</Dialog.Description>
		</Dialog.Header>
		<form onsubmit={submit} class="flex min-h-0 min-w-0 flex-col gap-6">
			<!-- Only the fields scroll; the title and buttons stay put. -->
			<div
				{@attach fadeWhenScrollable}
				class="-mx-6 -my-1 flex min-h-0 flex-col gap-4 overflow-y-auto px-6 py-1 data-more-below:[mask-image:linear-gradient(to_bottom,black_calc(100%-2rem),transparent)]"
			>
				<div class="flex flex-col gap-2">
					<Label for="mcp-name">Name</Label>
					<Input id="mcp-name" bind:value={name} required maxlength={64} placeholder="my-server" />
				</div>
				<div class="flex flex-col gap-2">
					<Label for="mcp-transport">Transport</Label>
					<Select.Root type="single" bind:value={transport}>
						<Select.Trigger id="mcp-transport" class="w-full"
							>{TRANSPORT_LABELS[transport]}</Select.Trigger
						>
						<Select.Content>
							<Select.Item value="http">{TRANSPORT_LABELS.http}</Select.Item>
							<Select.Item value="sse">{TRANSPORT_LABELS.sse}</Select.Item>
							{#if isAdmin}
								<Select.Item value="stdio">{TRANSPORT_LABELS.stdio}</Select.Item>
							{/if}
						</Select.Content>
					</Select.Root>
				</div>
				{#if transport === 'stdio'}
					<div class="flex flex-col gap-2">
						<Label for="mcp-command">Command</Label>
						<Input id="mcp-command" bind:value={command} required placeholder="npx" />
					</div>
					<div class="flex flex-col gap-2">
						<Label for="mcp-args">Arguments (one per line)</Label>
						<Textarea id="mcp-args" bind:value={args} rows={3} placeholder={ARGS_PLACEHOLDER} />
					</div>
					<p class="text-xs text-muted-foreground">
						Runs the command on the Chatty host (no shell) each time tools are loaded, with a
						minimal environment (PATH, HOME, …). Only add commands you trust.
					</p>
				{:else}
					<div class="flex flex-col gap-2">
						<Label for="mcp-url">URL</Label>
						<Input
							id="mcp-url"
							type="url"
							bind:value={url}
							required
							placeholder="https://example.com/mcp"
						/>
						{#if publicAddressesOnly}
							<p class="text-xs text-muted-foreground">
								Public or local-network addresses work; Chatty won’t connect your servers to
								localhost.
							</p>
						{/if}
					</div>
					{@render authFields()}
				{/if}
				{#if (isAdmin && !editing) || showPrivate}
					<!-- Who gets the tools, apart from how Chatty connects. -->
					<div class="flex flex-col gap-4 border-t border-border/60 pt-4">
						{#if isAdmin && !editing}
							<div class="flex flex-col gap-2">
								<Label for="mcp-access">Who can use it</Label>
								<Select.Root
									type="single"
									value={personal ? 'personal' : 'shared'}
									onValueChange={(value) => (personal = value === 'personal')}
								>
									<Select.Trigger id="mcp-access" class="w-full"
										>{personal ? ACCESS_LABELS.personal : ACCESS_LABELS.shared}</Select.Trigger
									>
									<Select.Content>
										<Select.Item value="shared">{ACCESS_LABELS.shared}</Select.Item>
										<Select.Item value="personal">{ACCESS_LABELS.personal}</Select.Item>
									</Select.Content>
								</Select.Root>
								<p class="text-xs text-muted-foreground">Can’t be changed later.</p>
							</div>
						{/if}
						{#if showPrivate}
							<div class="flex items-start justify-between gap-4">
								<div class="flex flex-col gap-1">
									<Label for="mcp-private">Returns private data</Label>
									<p class="text-xs text-pretty text-muted-foreground">
										Only chats on models trusted with private data get its tools. Using one makes
										the chat private. API keys never get it.
									</p>
								</div>
								<Switch id="mcp-private" bind:checked={isPrivate} class="mt-0.5" />
							</div>
						{/if}
					</div>
				{/if}
			</div>
			<!-- The form is tall on phones: one row of buttons leaves it more room. -->
			<Dialog.Footer class="flex-row *:flex-1 sm:*:flex-none">
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} type="button" variant="outline">Cancel</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={busy}>
					{#if editing}{busy ? 'Saving…' : 'Save changes'}{:else}{busy
							? 'Adding…'
							: 'Add server'}{/if}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>

{#snippet authFields()}
	<div class="flex min-w-0 flex-col gap-2">
		<Label for="mcp-auth">Authentication</Label>
		<Select.Root type="single" bind:value={authMode}>
			<Select.Trigger id="mcp-auth" class="w-full">{AUTH_LABELS[authMode]}</Select.Trigger>
			<Select.Content>
				<Select.Item value="token">{AUTH_LABELS.token}</Select.Item>
				<Select.Item value="oauth">{AUTH_LABELS.oauth}</Select.Item>
			</Select.Content>
		</Select.Root>
		{#if authMode === 'oauth'}
			<p class="text-xs text-muted-foreground">
				Everyone who can use it connects their own account under
				<a class="underline underline-offset-2" href={resolve('/settings/connections')}
					>Connected apps</a
				>.
			</p>
		{/if}
	</div>
	{#if authMode === 'token'}
		<div class="flex flex-col gap-2">
			<Label for="mcp-token">Token{editing ? '' : ' (optional)'}</Label>
			<Input
				id="mcp-token"
				type="password"
				bind:value={token}
				autocomplete="off"
				placeholder={server?.hasToken
					? 'Leave empty to keep the current token'
					: 'Sent as a Bearer token'}
			/>
		</div>
	{:else}
		<details class="group min-w-0" bind:open={registrationOpen}>
			<summary
				class="flex w-fit cursor-pointer list-none items-start gap-1.5 rounded-md py-1 text-sm font-medium text-foreground/80 outline-none group-open:text-foreground hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden"
			>
				<ChevronRightIcon
					class="mt-0.5 size-4 shrink-0 transition-transform group-open:rotate-90"
				/>
				<!-- Only the summary of a closed <details> shows, so the hint lives in here. -->
				<span class="flex flex-col gap-0.5">
					Register Chatty with your provider
					<span class="text-xs font-normal text-muted-foreground group-open:hidden"
						>Most providers need nothing here</span
					>
				</span>
			</summary>
			<div class="mt-3 flex flex-col gap-4">
				<div class="flex min-w-0 flex-col gap-3 rounded-2xl border p-4 text-xs">
					<p class="text-muted-foreground">
						If your provider asks for the app’s details, use these values.
					</p>
					<CopyValue label="Chatty’s client ID" value={oauth.clientMetadataUrl} />
					<CopyValue label="Redirect URL" value={oauth.redirectUrl} />
				</div>
				<div class="flex flex-col gap-2">
					<Label for="mcp-client-id">Client ID from your provider (optional)</Label>
					<!-- A secret or scopes only count with a client ID. -->
					<Input
						id="mcp-client-id"
						bind:value={clientId}
						autocomplete="off"
						required={!!(clientSecret || scope.trim())}
						oninvalid={() => (registrationOpen = true)}
						aria-describedby="mcp-client-id-hint"
					/>
					<p id="mcp-client-id-hint" class="text-xs text-muted-foreground">
						Only if it gave you one after registering by hand. Leave empty to register
						automatically.
					</p>
				</div>
				<div class="flex flex-col gap-2">
					<Label for="mcp-client-secret">Client secret (optional)</Label>
					<Input
						id="mcp-client-secret"
						type="password"
						bind:value={clientSecret}
						autocomplete="off"
						placeholder={server?.hasOauthClientSecret
							? 'Leave empty to keep the current secret'
							: 'Only for confidential clients'}
					/>
				</div>
				<div class="flex flex-col gap-2">
					<Label for="mcp-scope">Scopes (optional)</Label>
					<Input
						id="mcp-scope"
						bind:value={scope}
						autocomplete="off"
						placeholder="Default: what the server advertises"
					/>
				</div>
			</div>
		</details>
	{/if}
{/snippet}
