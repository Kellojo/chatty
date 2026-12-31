import { existsSync } from 'node:fs';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import adapter from '@sveltejs/adapter-node';
import { withPwa } from '@vite-pwa/sveltekit';
// Cleared on sign-out and account change (src/lib/offline-cache.ts).
import { USER_DATA_CACHES } from './src/lib/offline-cache.js';
import { OSM_TILE_ORIGIN } from './src/lib/map-tiles.js';
import { precacheTransform } from './scripts/pwa-precache.js';
import { chunkGroups } from './scripts/client-chunks.js';
import { withImportScripts } from './scripts/pwa-import-scripts.js';

// Runtime data at the repo root: never source, so the dev server doesn't watch it. On
// Windows a watched folder can't be renamed, which broke swapping in a bundled skill.
const RUNTIME_DIRS = ['data', 'memory', 'skills', 'documents', 'workspaces'].map((d) =>
	path.resolve(d)
);
const isRuntimeData = (file: string) => {
	const abs = path.resolve(file);
	return RUNTIME_DIRS.some((dir) => abs === dir || abs.startsWith(dir + path.sep));
};

// Files other apps may share into Chatty: the composer's attachment types
// (its file picker's `accept`). Android matches shares by MIME type.
const SHAREABLE_FILES = [
	'image/*',
	'application/pdf',
	'text/*',
	'application/json',
	'application/xml',
	'application/zip',
	'application/msword',
	'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
	'application/vnd.ms-excel',
	'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
	'application/vnd.ms-powerpoint',
	'application/vnd.openxmlformats-officedocument.presentationml.presentation',
	'.md',
	'.csv',
	'.json'
];

// Files the desktop app offers to open ("Open with Chatty"). Kept to documents
// you'd ask about; registering every image or text type would crowd the menu.
const OPENABLE_FILES: Record<string, string[]> = {
	'application/pdf': ['.pdf'],
	'text/markdown': ['.md', '.markdown'],
	'text/plain': ['.txt', '.log'],
	'text/csv': ['.csv'],
	'application/json': ['.json'],
	'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
	'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx']
};

export default defineConfig(({ mode }) => {
	if (mode !== 'test' && existsSync('.env')) process.loadEnvFile();

	return {
		define: {
			__VERSION__: JSON.stringify(process.env.npm_package_version)
		},
		plugins: [
			tailwindcss(),
			withPwa(
				{
					// Kit 3 drops the built-in $lib alias (it suggests #lib subpath imports).
					alias: { $lib: 'src/lib' },

					compilerOptions: {
						// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
						runes: ({ filename }) =>
							filename.split(/[/\\]/).includes('node_modules') ? undefined : true
					},

					// The cross-site form check moves to src/lib/server/csrf.ts, which exempts the
					// OAuth token endpoints other apps' servers post to (no Origin header).
					csrf: { trustedOrigins: ['*'] },

					csp: {
						mode: 'nonce',
						directives: {
							'default-src': ['self'],
							'script-src': ['self'],
							// 'unsafe-inline' is required for Svelte's inline style attributes;
							// it is ignored by browsers when a nonce/hash is present, so we
							// keep style-src nonce-free on purpose.
							'style-src': ['self', 'unsafe-inline'],
							// No other sites: an image URL in a reply could carry chat data out. Remote
							// images go through /api/image; the user's own avatar is added per request
							// (src/lib/server/avatarCsp.ts).
							'img-src': ['self', 'data:', 'blob:', OSM_TILE_ORIGIN],
							'font-src': ['self', 'data:'],
							// Read-aloud plays synthesized speech from blob: URLs and unlocks its
							// audio elements (for Safari) with a silent data: WAV.
							'media-src': ['self', 'data:', 'blob:'],
							'connect-src': ['self'],
							// The OpenUI YouTube component embeds the privacy-enhanced player,
							// and only after the user clicks play.
							'frame-src': ['self', 'https://www.youtube-nocookie.com'],
							'worker-src': ['self'],
							'manifest-src': ['self'],
							'object-src': ['none'],
							'base-uri': ['self'],
							'form-action': ['self'],
							'frame-ancestors': ['none']
						}
					},

					// adapter-auto only supports some environments, see https://svelte.dev/docs/kit/adapter-auto for a list.
					// If your environment is not supported, or you settled on a specific environment, switch out the adapter.
					// See https://svelte.dev/docs/kit/adapters for more information about adapters.
					// The service worker also loads our notification click handling and the
					// shares from other apps (static/notification-sw.js, static/share-target-sw.js).
					adapter: withImportScripts(adapter(), ['/notification-sw.js', '/share-target-sw.js'])
				},
				{
					// A new version waits until the user reloads from the update toast
					// (src/lib/pwa-update.ts), so a deploy never reloads mid-reply.
					registerType: 'prompt',
					// SvelteKit builds with relative paths, but /sw.js has to register from any page.
					buildBase: '/',
					scope: '/',
					injectRegister: false,
					manifest: {
						name: 'Chatty',
						short_name: 'Chatty',
						description: 'Self-hosted AI chat',
						theme_color: '#0e0d0c',
						background_color: '#0e0d0c',
						display: 'standalone',
						// Installed on desktop, the app draws into the title bar (the window
						// controls float over it); see --safe-top in src/routes/layout.css.
						display_override: ['window-controls-overlay'],
						// Linked from src/app.html. Opens on the new-chat page.
						id: '/',
						start_url: '/',
						scope: '/',
						// Share text, links and files from other apps into a new chat. The
						// service worker takes the POST (static/share-target-sw.js) and hands
						// it to the new-chat page, src/routes/(app)/+page.svelte.
						share_target: {
							action: '/share-target',
							method: 'POST',
							enctype: 'multipart/form-data',
							params: {
								title: 'share_title',
								text: 'share_text',
								url: 'share_url',
								files: [{ name: 'files', accept: SHAREABLE_FILES }]
							}
						},
						// Desktop "Open with Chatty": the new-chat page attaches the files it is
						// launched with (window.launchQueue).
						file_handlers: [{ action: '/', accept: OPENABLE_FILES }],
						// Long-press / right-click menu on the app icon.
						shortcuts: [
							{ name: 'New chat', short_name: 'Chat', url: '/?mode=chat' },
							{ name: 'New coding task', short_name: 'Coding', url: '/?mode=coding' },
							{ name: 'Agents', short_name: 'Agents', url: '/agents' }
						],
						icons: [
							{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
							{ src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
							{
								src: '/pwa-maskable-512x512.png',
								sizes: '512x512',
								type: 'image/png',
								purpose: 'maskable'
							}
						]
					},
					// HTML/data payloads can exceed the default 2 MiB precache limit.
					maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
					generateSW: {
						// Pages are server-rendered, so there's no precached app shell to fall
						// back to: a fallback of '/' made the service worker throw on start (it
						// isn't in the precache), so nothing worked offline. Navigations are
						// cached as they're visited instead (the 'pages' route below).
						navigateFallback: null,
						// static/offline.html is precached for the page route's fallback.
						globPatterns: ['client/**/*.{js,css,ico,png,svg,webp,webmanifest,html}'],
						// The plugin adds a pattern for prerendered pages, and there are none.
						globStrict: false,
						// Leaves lazily loaded chunks out of the precache (scripts/pwa-precache.ts).
						manifestTransforms: [precacheTransform()],
						runtimeCaching: [
							{
								// Build output that isn't precached (lazily loaded chunks): hashed and
								// immutable, so cached on first use and served from the cache after.
								urlPattern: ({ url }) =>
									url.origin === self.location.origin &&
									url.pathname.startsWith('/_app/immutable/'),
								handler: 'CacheFirst',
								options: {
									cacheName: 'app-chunks',
									cacheableResponse: { statuses: [200] },
									expiration: { maxEntries: 500, maxAgeSeconds: 60 * 24 * 60 * 60 }
								}
							},
							{
								// Pages: from the network, else the copy saved on the last visit, else
								// the offline page. Redirects (e.g. to /login) aren't saved. Server
								// endpoints that are navigated to (OAuth callbacks, file downloads, the
								// MCP gateway's approval page) always go to the server.
								urlPattern: ({ url, request }) =>
									request.mode === 'navigate' &&
									url.origin === self.location.origin &&
									!/^\/(?:api|oauth|\.well-known)\//.test(url.pathname),
								handler: 'NetworkFirst',
								options: {
									cacheName: USER_DATA_CACHES.pages,
									networkTimeoutSeconds: 5,
									cacheableResponse: { statuses: [200] },
									expiration: { maxEntries: 50, maxAgeSeconds: 7 * 24 * 60 * 60 },
									precacheFallback: { fallbackURL: '/offline.html' }
								}
							},
							{
								// Offline history browsing: sidebar conversation lists.
								urlPattern: ({ url, request }) =>
									request.method === 'GET' &&
									url.origin === self.location.origin &&
									/^\/api\/conversations(?:\/search)?$/.test(url.pathname),
								handler: 'NetworkFirst',
								options: {
									cacheName: USER_DATA_CACHES.conversations,
									networkTimeoutSeconds: 5,
									expiration: { maxEntries: 50, maxAgeSeconds: 7 * 24 * 60 * 60 }
								}
							},
							{
								// Conversation transcripts for offline reading: the chat page's
								// load data, which client navigations fetch as __data.json.
								urlPattern: ({ url, request }) =>
									request.method === 'GET' &&
									url.origin === self.location.origin &&
									/^\/chat\/[^/]+\/__data\.json$/.test(url.pathname),
								handler: 'NetworkFirst',
								options: {
									cacheName: USER_DATA_CACHES.chatPageData,
									networkTimeoutSeconds: 5,
									expiration: { maxEntries: 100, maxAgeSeconds: 7 * 24 * 60 * 60 }
								}
							},
							{
								// Every other page's load data, so moving between pages that were
								// visited keeps working offline (a failed __data.json fetch makes
								// SvelteKit fall back to a full navigation, which the 'pages' route
								// then answers from its cache or with the offline page).
								urlPattern: ({ url, request }) =>
									request.method === 'GET' &&
									url.origin === self.location.origin &&
									url.pathname.endsWith('/__data.json'),
								handler: 'NetworkFirst',
								options: {
									cacheName: USER_DATA_CACHES.pageData,
									networkTimeoutSeconds: 5,
									cacheableResponse: { statuses: [200] },
									expiration: { maxEntries: 50, maxAgeSeconds: 7 * 24 * 60 * 60 }
								}
							},
							{
								// Earlier pages of a transcript (keyed by their `before` cursor).
								urlPattern: ({ url, request }) =>
									request.method === 'GET' &&
									url.origin === self.location.origin &&
									/^\/api\/conversations\/[^/]+\/messages$/.test(url.pathname),
								handler: 'NetworkFirst',
								options: {
									cacheName: USER_DATA_CACHES.olderMessages,
									networkTimeoutSeconds: 5,
									expiration: { maxEntries: 200, maxAgeSeconds: 7 * 24 * 60 * 60 }
								}
							}
						]
					},
					devOptions: {
						enabled: false
					}
				}
			)
		],
		server: {
			watch: { ignored: isRuntimeData }
		},
		environments: {
			client: {
				build: {
					rolldownOptions: {
						output: {
							// Few, sensibly sized files instead of one per icon (scripts/client-chunks.ts).
							codeSplitting: { groups: chunkGroups() }
						}
					}
				}
			}
		},
		test: {
			expect: { requireAssertions: true },
			projects: [
				{
					extends: './vite.config.ts',
					test: {
						name: 'client',
						browser: {
							enabled: true,
							provider: playwright(),
							instances: [{ browser: 'chromium', headless: true }]
						},
						// The pages share one browser and its few connections to the test server: with a
						// page per CPU core they starve each other until tests time out.
						maxWorkers: 6,
						sequence: { groupOrder: 1 },
						include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
						exclude: ['src/lib/server/**']
					}
				},

				{
					extends: './vite.config.ts',
					test: {
						name: 'server',
						environment: 'node',
						include: ['src/**/*.{test,spec}.{js,ts}'],
						exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
					}
				}
			]
		}
	};
});
