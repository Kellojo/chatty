// The browser for Chatty's browser tools: one headless Chromium, served to Chatty
// over Playwright's protocol. Clients (Chatty) open their own contexts in it.
//
// Launched here rather than with `playwright run-server`, so a client can't pick
// its own launch options: run-server takes them from the connection, which would
// let a page that reached it start a browser without the egress proxy.
//
//   BROWSER_PROXY  Chatty's egress proxy, e.g. http://172.31.250.2:3130 (required)
//   PORT           where to listen (default 3000), on all interfaces
import { chromium } from 'playwright-core';

const proxy = process.env.BROWSER_PROXY;
if (!proxy) {
	console.error("BROWSER_PROXY must point at Chatty's egress proxy, e.g. http://172.31.250.2:3130");
	process.exit(1);
}
const port = Number(process.env.PORT || 3000);

const server = await chromium.launchServer({
	headless: true,
	host: process.env.HOST || '0.0.0.0',
	port,
	wsPath: '/',
	// Every request goes to the proxy, loopback included (Chromium bypasses it
	// for loopback otherwise).
	proxy: { server: proxy, bypass: '<-loopback>' },
	args: [
		// WebRTC would otherwise send UDP straight past the (TCP-only) proxy.
		'--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
		'--webrtc-ip-handling-policy=disable_non_proxied_udp'
	]
});
console.log(`Browser listening on ${server.wsEndpoint()}`);

const stop = async () => {
	await server.close();
	process.exit(0);
};
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
