// The browser tools' only way out to the network.
//
// The browser runs in its own container on an internal Docker network with no
// route anywhere (the `browser` service in docker-compose.yml), and is pointed at this proxy. Every
// connection it makes is checked here with the same address rules as `fetch`
// (net/safeFetch.ts): the target is resolved once, every address is checked, and
// the socket is opened to a checked address, never the hostname, so DNS
// rebinding can't slip a private address in between.
//
// It speaks plain HTTP proxying (absolute-URI requests) and CONNECT tunnels,
// which is all Chromium sends to an HTTP proxy (WebSockets and TLS go through
// CONNECT).

import dns from 'node:dns/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import { config } from '../config.js';
import { createLogger } from '../logger.js';
import {
	isBlockedAddress,
	isLinkLocalOrReserved,
	isLoopbackOrReserved,
	mappedV4
} from '../net/safeFetch.js';

const log = createLogger('browser-proxy');

const CONNECT_TIMEOUT_MS = 10_000;
/** A tunnel nobody sends anything on for this long is closed. */
const IDLE_TIMEOUT_MS = 60_000;
const MAX_TUNNELS = 256;
/**
 * Marks the proxy's own refusal of a plain-HTTP request. Chromium shows that as
 * an ordinary page (HTTPS refusals fail the tunnel instead), so navigation
 * checks for it to report the block.
 */
export const REFUSAL_HEADER = 'x-chatty-egress';

export interface EgressPolicy {
	/** ALLOW_PRIVATE_NETWORK_FETCH: private and LAN addresses are allowed, and any port. */
	allowPrivate: boolean;
	allowedPorts: ReadonlySet<number>;
	/** Ports of Chatty itself (the app and this proxy), never reachable on its own addresses. */
	ownPorts: ReadonlySet<number>;
	/** Chatty's own addresses, besides loopback. */
	ownAddresses: ReadonlySet<string>;
	/**
	 * The browser server's addresses: never reachable on any port, or a page could
	 * drive the browser it runs in.
	 */
	browserAddresses: ReadonlySet<string>;
	/** A browser server on this machine (development): its port on loopback. */
	browserLoopbackPort: number | null;
}

export class EgressRefusal extends Error {}

/** Loopback (127/8, ::1), IPv4-mapped forms included; `ip` is normalized. */
function isLoopback(ip: string): boolean {
	return isLoopbackOrReserved(ip) && !isLinkLocalOrReserved(ip);
}

/** IPv4-mapped IPv6 addresses (`::ffff:127.0.0.1`, `::ffff:7f00:1`) as plain IPv4. */
function normalize(ip: string): string {
	return mappedV4(ip) ?? ip.toLowerCase();
}

/**
 * Why `address:port` may not be reached by a browser at `client`, or null when
 * it may. `client` is the browser's own address: a page must not reach the
 * browser server it runs in.
 */
export function refusalFor(
	address: string,
	port: number,
	client: string | undefined,
	policy: EgressPolicy
): string | null {
	const ip = normalize(address);
	// Metadata endpoints, link-local, multicast: never, whatever the flags say.
	if (isLinkLocalOrReserved(ip)) return 'a link-local or reserved address';
	if (policy.browserAddresses.has(ip)) return 'the browser server';
	if (isLoopback(ip) && port === policy.browserLoopbackPort) return 'the browser server';
	if (!policy.allowPrivate) {
		if (isBlockedAddress(ip)) return 'a private or local address';
		if (!policy.allowedPorts.has(port)) return `port ${port}`;
		return null;
	}
	if (client && normalize(client) === ip && !isLoopback(ip)) return "the browser's own address";
	if ((isLoopback(ip) || policy.ownAddresses.has(ip)) && policy.ownPorts.has(port)) {
		return 'Chatty itself';
	}
	return null;
}

/** Splits `host:port` / `[v6]:port` from a CONNECT line. */
export function parseAuthority(authority: string): { host: string; port: number } | null {
	const m = /^(?:\[([^\]]+)\]|([^:[\]]+)):(\d{1,5})$/.exec(authority);
	if (!m) return null;
	const port = Number(m[3]);
	if (port < 1 || port > 65535) return null;
	return { host: (m[1] ?? m[2]).toLowerCase(), port };
}

type Resolve = (host: string) => Promise<string[]>;

const systemResolve: Resolve = async (host) =>
	(await dns.lookup(host, { all: true, verbatim: true })).map((a) => a.address);

/**
 * The addresses `host` may be reached at. Refuses when any of them is refused,
 * like `safeFetch`: a name that also points somewhere private is not trusted.
 */
export async function checkedAddresses(
	host: string,
	port: number,
	client: string | undefined,
	policy: EgressPolicy,
	resolve: Resolve = systemResolve
): Promise<string[]> {
	const bare = host.replace(/^\[|\]$/g, '');
	let addresses: string[];
	if (net.isIP(bare)) addresses = [bare];
	else {
		try {
			addresses = await resolve(bare);
		} catch {
			throw new EgressRefusal(`could not resolve ${bare}`);
		}
	}
	if (addresses.length === 0) throw new EgressRefusal(`no addresses for ${bare}`);
	for (const address of addresses) {
		const reason = refusalFor(address, port, client, policy);
		if (reason) throw new EgressRefusal(`${bare} is ${reason}`);
	}
	return addresses;
}

/** Connects to the first checked address that answers, in order. */
function connectFirst(addresses: string[], port: number): Promise<net.Socket> {
	return new Promise((resolve, reject) => {
		let index = 0;
		const attempt = () => {
			const socket = net.connect({ host: addresses[index], port });
			socket.setTimeout(CONNECT_TIMEOUT_MS);
			const fail = () => {
				socket.destroy();
				index++;
				if (index < addresses.length) attempt();
				else reject(new Error('connection failed'));
			};
			socket.once('timeout', fail);
			socket.once('error', fail);
			socket.once('connect', () => {
				socket.removeListener('timeout', fail);
				socket.removeListener('error', fail);
				socket.setTimeout(0);
				resolve(socket);
			});
		};
		attempt();
	});
}

function ownAddresses(): Set<string> {
	const out = new Set<string>();
	for (const list of Object.values(os.networkInterfaces())) {
		for (const entry of list ?? []) out.add(normalize(entry.address));
	}
	return out;
}

interface InterfaceAddress {
	address: string;
	cidr: string | null;
}

/**
 * This host's address on the network shared with `target` (the subnet of one
 * of its interfaces contains `target`), or null.
 */
export function interfaceFacing(
	target: string,
	interfaces: NodeJS.Dict<InterfaceAddress[]> = os.networkInterfaces()
): string | null {
	const ip = normalize(target);
	const family = net.isIP(ip) === 6 ? 'ipv6' : 'ipv4';
	for (const list of Object.values(interfaces)) {
		for (const entry of list ?? []) {
			if (!entry.cidr || net.isIP(entry.address) !== net.isIP(ip)) continue;
			const [base, prefix] = entry.cidr.split('/');
			const subnet = new net.BlockList();
			subnet.addSubnet(base, Number(prefix), family);
			if (subnet.check(ip, family)) return entry.address;
		}
	}
	return null;
}

/**
 * Where the proxy listens: BROWSER_PROXY_HOST when set; otherwise loopback for
 * a browser on this machine, or this host's address on the network it shares
 * with the browser (the compose file's internal `browser` network), so other
 * containers on Chatty's networks can't use the proxy.
 */
export async function proxyBindHost(resolve: Resolve = systemResolve): Promise<string> {
	if (config.BROWSER_PROXY_HOST) return config.BROWSER_PROXY_HOST;
	if (!config.BROWSER_WS_URL) throw new Error('BROWSER_WS_URL is not set');
	const host = new URL(config.BROWSER_WS_URL).hostname.replace(/^\[|\]$/g, '');
	const addresses = net.isIP(host) ? [host] : await resolve(host);
	if (addresses.some((a) => isLoopback(normalize(a)))) return '127.0.0.1';
	for (const address of addresses) {
		const local = interfaceFacing(address);
		if (local) return local;
	}
	throw new Error(
		`no network interface shares a subnet with the browser at ${host}; set BROWSER_PROXY_HOST`
	);
}

export async function policyFromConfig(): Promise<EgressPolicy> {
	const browserAddresses = new Set<string>();
	let browserLoopbackPort: number | null = null;
	if (config.BROWSER_WS_URL) {
		const url = new URL(config.BROWSER_WS_URL);
		const host = url.hostname.replace(/^\[|\]$/g, '');
		const resolved = net.isIP(host) ? [host] : await systemResolve(host).catch(() => []);
		for (const address of resolved.map(normalize)) {
			// On this machine (development), only its port: loopback is also where dev sites run.
			if (isLoopback(address)) browserLoopbackPort = Number(url.port || 80);
			else browserAddresses.add(address);
		}
	}
	return {
		allowPrivate: config.ALLOW_PRIVATE_NETWORK_FETCH,
		allowedPorts: config.BROWSER_ALLOWED_PORTS,
		ownPorts: new Set([config.PORT, config.BROWSER_PROXY_PORT]),
		ownAddresses: ownAddresses(),
		browserAddresses,
		browserLoopbackPort
	};
}

export interface EgressProxy {
	readonly port: number;
	close(): Promise<void>;
}

/** Starts the proxy. `resolve` is for tests. */
export function startEgressProxy(
	host: string,
	port: number,
	policy: EgressPolicy,
	resolve: Resolve = systemResolve
): Promise<EgressProxy> {
	const sockets = new Set<net.Socket>();
	const track = (socket: net.Socket) => {
		sockets.add(socket);
		socket.once('close', () => sockets.delete(socket));
	};

	const server = http.createServer(async (req, res) => {
		// Plain HTTP through a proxy: the request line carries the absolute URL.
		let url: URL;
		try {
			url = new URL(req.url ?? '');
		} catch {
			res.writeHead(400).end();
			return;
		}
		if (url.protocol !== 'http:') {
			res.writeHead(400).end();
			return;
		}
		const targetPort = Number(url.port || 80);
		let addresses: string[];
		try {
			addresses = await checkedAddresses(
				url.hostname,
				targetPort,
				req.socket.remoteAddress,
				policy,
				resolve
			);
		} catch (e) {
			res
				.writeHead(403, { 'content-type': 'text/plain', [REFUSAL_HEADER]: 'blocked' })
				.end(refusalText(e));
			return;
		}
		const headers = { ...req.headers };
		delete headers['proxy-connection'];
		delete headers['proxy-authorization'];
		const upstream = http.request({
			// The checked address, with the original Host header.
			host: addresses[0],
			port: targetPort,
			method: req.method,
			path: `${url.pathname}${url.search}`,
			headers,
			timeout: IDLE_TIMEOUT_MS
		});
		upstream.on('response', (up) => {
			res.writeHead(up.statusCode ?? 502, up.headers);
			up.pipe(res);
		});
		upstream.on('timeout', () => upstream.destroy());
		// The browser gave up on the request: stop downloading it.
		res.on('close', () => upstream.destroy());
		upstream.on('error', () => {
			if (!res.headersSent) res.writeHead(502).end();
			else res.destroy();
		});
		req.pipe(upstream);
	});

	server.on('connect', async (req: http.IncomingMessage, client: net.Socket, head: Buffer) => {
		track(client);
		client.on('error', () => client.destroy());
		const reply = (status: string, body = '') => {
			if (client.writable) {
				client.end(
					`HTTP/1.1 ${status}\r\ncontent-length: ${Buffer.byteLength(body)}\r\n\r\n${body}`
				);
			}
		};
		if (sockets.size > MAX_TUNNELS * 2) return reply('503 Service Unavailable');
		const target = parseAuthority(req.url ?? '');
		if (!target) return reply('400 Bad Request');
		let addresses: string[];
		try {
			addresses = await checkedAddresses(
				target.host,
				target.port,
				client.remoteAddress,
				policy,
				resolve
			);
		} catch (e) {
			log.info('Refused browser connection', { target: req.url, reason: refusalText(e) });
			return reply('403 Forbidden', refusalText(e));
		}
		let upstream: net.Socket;
		try {
			upstream = await connectFirst(addresses, target.port);
		} catch {
			return reply('502 Bad Gateway');
		}
		if (client.destroyed) {
			upstream.destroy();
			return;
		}
		track(upstream);
		client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
		if (head.length > 0) upstream.write(head);
		for (const s of [client, upstream]) {
			s.setTimeout(IDLE_TIMEOUT_MS, () => {
				client.destroy();
				upstream.destroy();
			});
		}
		upstream.on('error', () => client.destroy());
		client.on('error', () => upstream.destroy());
		// Half-close the other side so data still in flight is delivered; the idle
		// timeout cleans up anything that never finishes.
		upstream.on('close', () => client.end());
		client.on('close', () => upstream.end());
		client.pipe(upstream);
		upstream.pipe(client);
	});
	server.on('connection', track);
	server.on('clientError', (_e, socket) => socket.destroy());

	return new Promise((resolve, reject) => {
		server.once('error', reject);
		server.listen(port, host, () => {
			server.removeListener('error', reject);
			const address = server.address();
			resolve({
				port: typeof address === 'object' && address ? address.port : port,
				close: () =>
					new Promise<void>((done) => {
						for (const socket of sockets) socket.destroy();
						server.close(() => done());
					})
			});
		});
	});
}

function refusalText(e: unknown): string {
	return e instanceof EgressRefusal ? `blocked: ${e.message}` : 'blocked';
}
