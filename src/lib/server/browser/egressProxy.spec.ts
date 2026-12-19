import http from 'node:http';
import net from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	checkedAddresses,
	interfaceFacing,
	EgressRefusal,
	parseAuthority,
	refusalFor,
	startEgressProxy,
	type EgressPolicy,
	type EgressProxy
} from './egressProxy.js';

const strict: EgressPolicy = {
	allowPrivate: false,
	allowedPorts: new Set([80, 443]),
	ownPorts: new Set([3000, 3130]),
	ownAddresses: new Set(['172.31.250.2']),
	browserAddresses: new Set(['172.31.250.3']),
	browserLoopbackPort: null
};
const lan: EgressPolicy = { ...strict, allowPrivate: true };

describe('refusalFor', () => {
	it('allows public addresses on allowed ports', () => {
		expect(refusalFor('93.184.215.14', 443, undefined, strict)).toBeNull();
		expect(refusalFor('2606:4700::1111', 80, undefined, strict)).toBeNull();
	});

	it('refuses private, loopback and metadata addresses', () => {
		for (const ip of [
			'127.0.0.1',
			'10.0.0.5',
			'192.168.1.1',
			'::1',
			'fd00::1',
			'::ffff:127.0.0.1'
		]) {
			expect(refusalFor(ip, 443, undefined, strict)).not.toBeNull();
		}
		expect(refusalFor('169.254.169.254', 80, undefined, strict)).toMatch(/link-local/);
	});

	it('refuses ports outside the list', () => {
		expect(refusalFor('93.184.215.14', 22, undefined, strict)).toBe('port 22');
	});

	it('with private access, allows the LAN and any port, but never metadata', () => {
		expect(refusalFor('10.0.0.5', 22, undefined, lan)).toBeNull();
		expect(refusalFor('127.0.0.1', 5173, undefined, lan)).toBeNull();
		expect(refusalFor('169.254.169.254', 80, undefined, lan)).not.toBeNull();
		expect(refusalFor('fe80::1', 80, undefined, lan)).not.toBeNull();
	});

	it('sees through IPv4-mapped IPv6 forms', () => {
		expect(refusalFor('::ffff:7f00:1', 443, undefined, strict)).not.toBeNull();
		expect(refusalFor('::ffff:7f00:1', 3000, undefined, lan)).toBe('Chatty itself');
		expect(refusalFor('::ffff:ac1f:fa03', 3000, undefined, lan)).toBe('the browser server');
	});

	it('never reaches the browser server, on any port', () => {
		expect(refusalFor('172.31.250.3', 9999, undefined, lan)).toBe('the browser server');
		const local = { ...lan, browserAddresses: new Set<string>(), browserLoopbackPort: 3555 };
		expect(refusalFor('127.0.0.2', 3555, undefined, local)).toBe('the browser server');
		expect(refusalFor('::ffff:7f00:1', 3555, undefined, local)).toBe('the browser server');
		expect(refusalFor('127.0.0.1', 5173, undefined, local)).toBeNull();
	});

	it('with private access, still refuses Chatty itself and the browser', () => {
		expect(refusalFor('127.0.0.1', 3000, undefined, lan)).toBe('Chatty itself');
		expect(refusalFor('172.31.250.2', 3130, undefined, lan)).toBe('Chatty itself');
		expect(refusalFor('172.31.250.4', 3000, '172.31.250.4', lan)).toBe("the browser's own address");
	});
});

describe('parseAuthority', () => {
	it('parses hosts, IPv6 literals and ports', () => {
		expect(parseAuthority('example.com:443')).toEqual({ host: 'example.com', port: 443 });
		expect(parseAuthority('[::1]:8080')).toEqual({ host: '::1', port: 8080 });
		expect(parseAuthority('example.com')).toBeNull();
		expect(parseAuthority('example.com:99999')).toBeNull();
	});
});

describe('checkedAddresses', () => {
	it('refuses a name when any of its addresses is private', async () => {
		const resolve = async () => ['93.184.215.14', '10.0.0.1'];
		await expect(checkedAddresses('mixed.test', 443, undefined, strict, resolve)).rejects.toThrow(
			EgressRefusal
		);
	});

	it('returns the checked addresses for a public name', async () => {
		const resolve = async () => ['93.184.215.14'];
		await expect(checkedAddresses('ok.test', 443, undefined, strict, resolve)).resolves.toEqual([
			'93.184.215.14'
		]);
	});

	it('checks IP literals without resolving', async () => {
		const resolve = async (): Promise<string[]> => {
			throw new Error('should not resolve');
		};
		await expect(checkedAddresses('[::1]', 443, undefined, strict, resolve)).rejects.toThrow(
			/private or local/
		);
	});
});

describe('egress proxy', () => {
	let target: http.Server;
	let targetPort: number;
	let proxy: EgressProxy;
	/** Pretends every name is public but connects to the local test server. */
	let policy: EgressPolicy;

	beforeAll(async () => {
		target = http.createServer((_req, res) => res.end('hello'));
		await new Promise<void>((r) => target.listen(0, '127.0.0.1', r));
		targetPort = (target.address() as net.AddressInfo).port;
		// Loopback stands in for "the internet" here, so the test runs offline.
		policy = { ...lan, ownPorts: new Set([1]) };
		proxy = await startEgressProxy('127.0.0.1', 0, policy, async (host) =>
			host === 'public.test' ? ['127.0.0.1'] : ['169.254.169.254']
		);
	});

	afterAll(async () => {
		await proxy.close();
		await new Promise<void>((r) => target.close(() => r()));
	});

	const connect = (authority: string): Promise<string> =>
		new Promise((resolve, reject) => {
			const socket = net.connect(proxy.port, '127.0.0.1', () => {
				socket.write(`CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n\r\n`);
			});
			let data = '';
			socket.on('data', (chunk) => {
				data += chunk.toString();
				if (data.includes('\r\n\r\n')) {
					if (data.startsWith('HTTP/1.1 200')) {
						socket.write('GET / HTTP/1.1\r\nHost: public.test\r\nConnection: close\r\n\r\n');
					} else socket.end();
				}
			});
			socket.on('end', () => resolve(data));
			socket.on('error', reject);
		});

	it('tunnels to an allowed target', async () => {
		const response = await connect(`public.test:${targetPort}`);
		expect(response).toMatch(/^HTTP\/1.1 200 Connection Established/);
		expect(response).toContain('hello');
	});

	it('refuses a target that resolves to a metadata address', async () => {
		const response = await connect('metadata.test:80');
		expect(response).toMatch(/^HTTP\/1.1 403/);
		expect(response).toContain('link-local');
	});

	it('proxies plain HTTP requests to the checked address', async () => {
		const body = await new Promise<string>((resolve, reject) => {
			const req = http.request(
				{
					host: '127.0.0.1',
					port: proxy.port,
					path: `http://public.test:${targetPort}/`,
					headers: { host: `public.test:${targetPort}` }
				},
				(res) => {
					let out = '';
					res.on('data', (c) => (out += c));
					res.on('end', () => resolve(`${res.statusCode} ${out}`));
				}
			);
			req.on('error', reject);
			req.end();
		});
		expect(body).toBe('200 hello');
	});
});

describe('interfaceFacing', () => {
	const interfaces = {
		lo: [{ address: '127.0.0.1', cidr: '127.0.0.1/8' }],
		eth0: [{ address: '172.18.0.5', cidr: '172.18.0.0/16' }],
		eth1: [{ address: '172.19.0.2', cidr: '172.19.0.0/16' }]
	};

	it("finds this host's address on the browser's network", () => {
		expect(interfaceFacing('172.19.0.3', interfaces)).toBe('172.19.0.2');
		expect(interfaceFacing('::ffff:172.19.0.3', interfaces)).toBe('172.19.0.2');
	});

	it('returns null when no interface shares a subnet', () => {
		expect(interfaceFacing('10.1.2.3', interfaces)).toBeNull();
	});
});
