// Integration test through Caddy: the compose is up with deploy/compose.sim.yaml (the API runs with
// the simulator) and this file talks to it over real HTTPS, with no browser (ADR-0013).
// See deploy/compose.sim.yaml for how to start it. Run with `yarn test:caddy`.
import { execFileSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import type { LookupFunction } from 'node:net';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const DOMAIN = process.env.DZ_DOMAIN ?? 'dz.localhost';
const ORIGIN = `https://${DOMAIN}`;
const COMPOSE = ['-f', 'compose.yaml', '-f', 'compose.sim.yaml'];
const DEPLOY_DIR = path.resolve(import.meta.dirname, '..');
// Where Caddy keeps the certificate of its internal authority (the public one: the key stays put).
const CADDY_ROOT_CERTIFICATE = '/data/caddy/pki/authorities/local/root.crt';

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: " +
  'https://images.steamusercontent.com https://steamuserimages-a.akamaihd.net ' +
  'https://cdn.akamai.steamstatic.com https://shared.akamai.steamstatic.com ' +
  'https://cdn.cloudflare.steamstatic.com; ' +
  "font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; " +
  "form-action 'self'; frame-ancestors 'none'";

// The other site of the machine (compose.sim.yaml), and the container that stands in for it.
const SECOND_DOMAIN = 'second.localhost';
const STAND_IN = 'dz-test-second-site';

const CSRF_HEADERS = { 'X-DZ-CSRF': '1' };
const SESSION_COOKIE = '__Host-dz_session';

// The name resolves to this machine without depending on the resolver of the host.
const lookup: LookupFunction = (_hostname, options, callback) => {
  if (options.all) callback(null, [{ address: '127.0.0.1', family: 4 }]);
  else callback(null, '127.0.0.1', 4);
};

let ca: string;

interface Reply {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

interface RequestOptions {
  hostname?: string;
  scheme?: 'http' | 'https';
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
}

function baseOptions(scheme: 'http' | 'https', hostname = DOMAIN) {
  return scheme === 'https' ? { hostname, port: 443, ca, lookup } : { hostname, port: 80, lookup };
}

// Node's own client, with no redirects and no decompression: the test sees what Caddy sent.
function send(urlPath: string, options: RequestOptions = {}): Promise<Reply> {
  const { hostname, scheme = 'https', method = 'GET', headers = {}, body } = options;
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const requestHeaders = {
    ...headers,
    ...(payload === undefined
      ? {}
      : {
          'Content-Type': 'application/json',
          'Content-Length': String(Buffer.byteLength(payload)),
        }),
  };

  return new Promise((resolve, reject) => {
    const onResponse = (response: http.IncomingMessage) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () =>
        resolve({
          status: response.statusCode ?? 0,
          headers: response.headers,
          body: Buffer.concat(chunks),
        }),
      );
    };
    const settings = {
      ...baseOptions(scheme, hostname),
      path: urlPath,
      method,
      headers: requestHeaders,
    };
    const request =
      scheme === 'https' ? https.request(settings, onResponse) : http.request(settings, onResponse);
    request.on('error', reject);
    request.end(payload);
  });
}

const text = (reply: Reply) => reply.body.toString('utf8');
const json = (reply: Reply): unknown => JSON.parse(text(reply));

function base32Decode(encoded: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bytes: number[] = [];
  let bits = 0;
  let value = 0;
  for (const char of encoded.replace(/=+$/, '')) {
    value = (value << 5) | alphabet.indexOf(char);
    bits += 5;
    if (bits < 8) continue;
    bytes.push((value >>> (bits - 8)) & 255);
    bits -= 8;
    value &= (1 << bits) - 1;
  }
  return Buffer.from(bytes);
}

// RFC 6238 with the parameters of every authenticator app: SHA-1, 6 digits, 30 s.
function totpCode(secret: string): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
  const binary = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 1_000_000).padStart(6, '0');
}

function compose(...args: string[]): string {
  return execFileSync('docker', ['compose', ...COMPOSE, ...args], {
    cwd: DEPLOY_DIR,
    encoding: 'utf8',
  });
}

// The cookie the reply sets, as "name=value", or the previous one when it sets none.
function sessionCookie(reply: Reply, previous?: string): string {
  const header = (reply.headers['set-cookie'] ?? []).find((cookie) =>
    cookie.startsWith(`${SESSION_COOKIE}=`),
  );
  const cookie = header?.split(';')[0];
  const current = cookie ?? previous;
  if (current === undefined) throw new Error('the reply set no session cookie');
  return current;
}

// An account that went through the whole first access, as the maintainer's team will: created by
// the CLI, temporary password, new password, authenticator code. Returns its session cookie.
async function signInWithNewAccount(): Promise<string> {
  const username = `caddy-${randomBytes(4).toString('hex')}`;
  const output = compose('exec', '-T', 'api', 'node', 'dist/cli.js', 'create-user', username);
  const temporary = /^Senha temporária: (.+)$/m.exec(output)?.[1];
  if (temporary === undefined) throw new Error('create-user did not print the temporary password');

  const post = (urlPath: string, cookie: string | undefined, body?: unknown) =>
    send(urlPath, {
      method: 'POST',
      headers: { ...CSRF_HEADERS, Origin: ORIGIN, ...(cookie ? { Cookie: cookie } : {}) },
      body,
    });

  const login = await post('/api/auth/login', undefined, { username, password: temporary });
  expect(login.status, text(login)).toBe(200);
  let cookie = sessionCookie(login);

  const password = await post('/api/auth/first-access/password', cookie, {
    newPassword: 'a long password for the caddy test',
  });
  expect(password.status, text(password)).toBe(200);
  cookie = sessionCookie(password, cookie);

  const enrollment = await post('/api/auth/first-access/totp', cookie);
  expect(enrollment.status, text(enrollment)).toBe(200);
  const { secret } = json(enrollment) as { secret: string };

  const confirmed = await post('/api/auth/first-access/totp/confirm', cookie, {
    code: totpCode(secret),
  });
  expect(confirmed.status, text(confirmed)).toBe(200);
  expect(json(confirmed)).toMatchObject({ state: 'active' });
  return sessionCookie(confirmed, cookie);
}

interface EventStream {
  response: http.IncomingMessage;
  chunks: { at: number; text: string }[];
  close: () => void;
}

// Every piece of the stream with the time it arrived, from the real clock.
function openEvents(cookie: string): Promise<EventStream> {
  return new Promise((resolve, reject) => {
    const request = https.request(
      {
        ...baseOptions('https'),
        path: '/api/events',
        headers: { Accept: 'text/event-stream', 'Accept-Encoding': 'gzip, zstd', Cookie: cookie },
      },
      (response) => {
        const chunks: EventStream['chunks'] = [];
        response.setEncoding('utf8');
        response.on('data', (piece: string) => chunks.push({ at: Date.now(), text: piece }));
        response.on('error', () => undefined);
        resolve({ response, chunks, close: () => request.destroy() });
      },
    );
    request.on('error', reject);
    request.end();
  });
}

beforeAll(() => {
  ca = compose('exec', '-T', 'caddy', 'cat', CADDY_ROOT_CERTIFICATE);
  expect(ca).toContain('BEGIN CERTIFICATE');
});

describe('through Caddy', () => {
  describe('event stream', () => {
    it('delivers each heartbeat on its own, as the API sends it', async () => {
      const cookie = await signInWithNewAccount();
      const stream = await openEvents(cookie);
      try {
        expect(stream.response.statusCode).toBe(200);
        expect(stream.response.headers['content-type']).toMatch(/^text\/event-stream/);
        expect(stream.response.headers['content-encoding']).toBeUndefined();

        const heartbeats = () => stream.chunks.filter(({ text }) => text.includes('heartbeat'));
        await vi.waitFor(() => expect(heartbeats()).toHaveLength(2), {
          timeout: 45_000,
          interval: 250,
        });

        // A stream held in a buffer would hand over both at once, or none.
        const [first, second] = heartbeats();
        expect(first?.text).toMatch(/^event: heartbeat\ndata: \{.+\}\n\n$/);
        expect(second?.text).toMatch(/^event: heartbeat\ndata: \{.+\}\n\n$/);
        const gap = (second?.at ?? 0) - (first?.at ?? 0);
        expect(gap).toBeGreaterThan(12_000);
        expect(gap).toBeLessThan(18_000);
      } finally {
        stream.close();
      }
    });
  });

  describe('security headers', () => {
    const paths = ['/', '/mods', '/api/health', '/api/nao-existe', '/api/events'];

    it.each(paths)('are on the answer of %s', async (urlPath) => {
      const { headers } = await send(urlPath);

      expect(headers['strict-transport-security']).toBe('max-age=31536000');
      expect(headers['content-security-policy']).toBe(CSP);
      expect(headers['x-content-type-options']).toBe('nosniff');
      expect(headers['referrer-policy']).toBe('same-origin');
      expect(headers['permissions-policy']).toBe(
        'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
      );
      expect(headers.server).toBeUndefined();
    });
  });

  describe('HTTPS', () => {
    it('redirects HTTP to HTTPS', async () => {
      const reply = await send('/mods?x=1', { scheme: 'http' });

      expect(reply.status).toBeGreaterThanOrEqual(301);
      expect(reply.status).toBeLessThanOrEqual(308);
      expect(reply.headers.location).toBe(`${ORIGIN}/mods?x=1`);
    });
  });

  describe('routes', () => {
    it('answers /api/health from the API', async () => {
      const reply = await send('/api/health');

      expect(reply.status).toBe(200);
      expect(json(reply)).toEqual({ status: 'ok' });
    });

    it('lets the API answer an unknown /api path, never the front', async () => {
      const reply = await send('/api/nao-existe');

      expect(reply.status).toBe(404);
      expect(reply.headers['content-type']).toMatch(/^application\/json/);
      expect(json(reply)).toMatchObject({ code: 'NOT_FOUND' });
    });

    it('gives index.html to an address of the front', async () => {
      const [home, route] = await Promise.all([send('/'), send('/mods')]);

      expect(route.status).toBe(200);
      expect(text(route)).toContain('id="root"');
      expect(route.body.equals(home.body)).toBe(true);
    });
  });

  describe('static files', () => {
    const assetOf = async () => {
      const page = text(await send('/'));
      const asset = /\/assets\/[^"']+\.js/.exec(page)?.[0];
      if (asset === undefined) throw new Error('index.html does not load a script from /assets');
      return asset;
    };

    it('keeps the files of /assets forever and makes the pages be asked for again', async () => {
      const asset = await send(await assetOf());
      const home = await send('/');
      const route = await send('/mods');

      expect(asset.status).toBe(200);
      expect(asset.headers['cache-control']).toBe('public, max-age=31536000, immutable');
      expect(home.headers['cache-control']).toBe('no-cache');
      expect(route.headers['cache-control']).toBe('no-cache');
    });

    it('compresses the files when the request accepts it', async () => {
      const reply = await send(await assetOf(), { headers: { 'Accept-Encoding': 'gzip' } });

      expect(reply.headers['content-encoding']).toBe('gzip');
      expect(reply.headers.vary).toContain('Accept-Encoding');
    });
  });

  describe('second site', () => {
    const remove = () => execFileSync('docker', ['rm', '--force', STAND_IN], { stdio: 'ignore' });

    afterAll(remove);

    it('answers 502 while the other project is down, and the dashboard keeps working', async () => {
      const [other, own] = await Promise.all([
        send('/', { hostname: SECOND_DOMAIN }),
        send('/api/health'),
      ]);

      expect(other.status).toBe(502);
      expect(own.status).toBe(200);
    });

    it('forwards the site as it is, over HTTPS, to the other project', async () => {
      // The web image has a Caddy: here it only says what reached it.
      const said = '{http.request.host} {http.request.header.X-Forwarded-Proto} {http.request.uri}';
      execFileSync('docker', [
        ...['run', '--detach', '--name', STAND_IN],
        ...['--network', 'web-proxy', '--network-alias', 'home-dash'],
        ...['dz-dashboard/web:dev', 'caddy', 'respond', '--listen', ':80', '--body', said],
      ]);

      const reply = await vi.waitFor(
        async () => {
          const answer = await send('/api/health?x=1', { hostname: SECOND_DOMAIN });
          expect(answer.status).toBe(200);
          return answer;
        },
        { timeout: 20_000, interval: 500 },
      );
      expect(text(reply)).toBe(`${SECOND_DOMAIN} https /api/health?x=1`);
      // The headers of the dashboard are not forced on the other site.
      expect(reply.headers['content-security-policy']).toBeUndefined();
    });

    it('redirects HTTP to HTTPS', async () => {
      const reply = await send('/x', { hostname: SECOND_DOMAIN, scheme: 'http' });

      expect(reply.headers.location).toBe(`https://${SECOND_DOMAIN}/x`);
    });
  });

  describe('Origin', () => {
    const logout = (origin: string) =>
      send('/api/auth/logout', { method: 'POST', headers: { ...CSRF_HEADERS, Origin: origin } });

    it('reaches the API as the browser sent it', async () => {
      const own = await logout(ORIGIN);
      const other = await logout('https://another-site.example');

      expect(own.status).toBe(204);
      expect(other.status).toBe(403);
      expect(json(other)).toMatchObject({ code: 'CSRF_REJECTED' });
    });
  });
});
