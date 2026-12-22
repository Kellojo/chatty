import { createAuthClient } from 'better-auth/svelte';

// better-auth >=1.7 routes generic OAuth providers through the core
// `signIn.social` endpoint, so no client plugin is needed.
// Only the login and signup pages use it: the app shell just signs out (sign-out.ts).
export const authClient = createAuthClient();
