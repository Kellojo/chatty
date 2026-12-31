// The browser for Chatty's browser tools: one Chromium, served to Chatty over
// Playwright's protocol. Clients (Chatty) open their own contexts in it.
//
// Launched here rather than with `playwright run-server`, so a client can't pick
// its own launch options: run-server takes them from the connection, which would
// let a page that reached it start a browser without the egress proxy.
//
// In the container Chromium runs with a window, on a virtual display (Xvfb).
// Headless Chromium is a cut-down build that names itself "HeadlessChrome" in
// every request and lacks things sites expect (plugins, window.chrome), so many
// of them turn it away before anyone gets to sign in.
//
//   BROWSER_PROXY  Chatty's egress proxy, e.g. http://172.31.250.2:3130 (required)
//   PORT           where to listen (default 3000), on all interfaces
//   HEADLESS       1 runs without a window; the default outside Linux, where the
//                  window would open on your desktop
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

const proxy = process.env.BROWSER_PROXY;
if (!proxy) {
	console.error("BROWSER_PROXY must point at Chatty's egress proxy, e.g. http://172.31.250.2:3130");
	process.exit(1);
}
const port = Number(process.env.PORT || 3000);
const headless = process.env.HEADLESS ? process.env.HEADLESS === '1' : process.platform !== 'linux';

/** Starts a virtual display and resolves with its name (":0") once it accepts windows. */
function startDisplay() {
	return new Promise((resolve, reject) => {
		// Same size as the `screen` Chatty gives its pages (browser/sessions.ts).
		const args = ['-displayfd', '3', '-screen', '0', '1920x1080x24', '-nolisten', 'tcp'];
		const xvfb = spawn('Xvfb', args, { stdio: ['ignore', 'ignore', 'inherit', 'pipe'] });
		xvfb.once('error', reject);
		// Chromium can't outlive its display; let the container restart both.
		xvfb.once('exit', (code) => {
			console.error(`Xvfb exited (${code})`);
			process.exit(1);
		});
		xvfb.stdio[3].once('data', (number) => resolve(`:${String(number).trim()}`));
	});
}

const env = { ...process.env };
if (!headless && !env.DISPLAY) env.DISPLAY = await startDisplay();

const server = await chromium.launchServer({
	headless,
	env,
	host: process.env.HOST || '0.0.0.0',
	port,
	wsPath: '/',
	// Every request goes to the proxy, loopback included (Chromium bypasses it
	// for loopback otherwise).
	proxy: { server: proxy, bypass: '<-loopback>' },
	args: [
		// WebRTC would otherwise send UDP straight past the (TCP-only) proxy.
		'--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
		'--webrtc-ip-handling-policy=disable_non_proxied_udp',
		// Sites refuse sign-ins to browsers with navigator.webdriver set, also when the
		// user is the one typing (Take control). Bot checks still go to the user.
		'--disable-blink-features=AutomationControlled'
	]
});
console.log(`Browser listening on ${server.wsEndpoint()}`);

const stop = async () => {
	await server.close();
	process.exit(0);
};
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
