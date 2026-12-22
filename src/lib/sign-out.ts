import { resolve } from '$app/paths';
import { toast } from 'svelte-sonner';
import { disablePush } from '$lib/notifications/push.js';
import { clearUserDataCaches } from '$lib/offline-cache.js';

/** Longest sign-out waits for push teardown before going ahead anyway. */
const PUSH_TEARDOWN_TIMEOUT_MS = 3000;

/**
 * Ends the session and leaves for the login page; on failure, says so and stays put.
 * Turns off push on this device first, and drops the offline chat caches.
 * A full page load, so nothing from the signed-in session stays in memory.
 * Resolves `false` if signing out failed.
 */
export async function signOutToLogin(): Promise<boolean> {
	// Stop pushes first, while still signed in to unregister: a signed-out
	// phone must not keep showing this account's chats on its lock screen.
	// Bounded: in the installed iOS app the service worker / push calls can stall
	// indefinitely, which left the button spinning and the session alive.
	await Promise.race([
		disablePush().catch(() => undefined),
		new Promise<void>((done) => setTimeout(done, PUSH_TEARDOWN_TIMEOUT_MS))
	]);
	try {
		// A plain request rather than better-auth's client, which this would otherwise
		// be the only reason to load with every page.
		const res = await fetch('/api/auth/sign-out', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: '{}'
		});
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
	} catch {
		toast.error("Couldn't sign out. Try again.");
		return false;
	}
	// The service worker's offline copies of this account's chats.
	await clearUserDataCaches();
	window.location.assign(resolve('/login'));
	return true;
}
