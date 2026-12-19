import { ErrorResponse } from '@dz/shared';
import { type FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SESSION_COOKIE } from '../modules/auth';
import { buildApp } from './http';
import { createSecurityFixture, TEST_ORIGIN, type SecurityFixture } from './test-support';

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

// One route of each access level, and one that says nothing.
const probeRoutes: FastifyPluginCallbackZod = (app, _options, done) => {
  const show = (request: { session: { username: string } | null }) => ({
    who: request.session?.username ?? null,
  });
  for (const method of ['get', 'post'] as const) {
    app[method]('/api/probe/public', { config: { access: 'public' } }, show);
    app[method]('/api/probe/totp', { config: { access: 'totp_required' } }, show);
    app[method]('/api/probe/first-access', { config: { access: 'first_access' } }, show);
    app[method]('/api/probe/active', { config: { access: 'active', permission: 'any' } }, show);
    app[method]('/api/probe/undeclared', { config: { permission: 'any' } }, show);
    app[method]('/api/probe/admin', { config: { permission: 'admin' } }, show);
  }
  done();
};

let fixture: SecurityFixture;
let app: ReturnType<typeof buildApp>;
let userId: number;

beforeEach(() => {
  fixture = createSecurityFixture();
  app = buildApp({ routes: [probeRoutes], protection: fixture.protection });
  userId = fixture.addUser('ana');
});

afterEach(async () => {
  await app.close();
  fixture.cleanup();
});

const omit = (headers: Record<string, string>, name: string) =>
  Object.fromEntries(Object.entries(headers).filter(([key]) => key !== name));

const get = (url: string, cookie?: string) =>
  app.inject({ method: 'GET', url, headers: cookie === undefined ? {} : { cookie } });
const post = (url: string, headers: Record<string, string>) =>
  app.inject({ method: 'POST', url, headers, payload: {} });
const codeOf = (response: { json(): unknown }) => ErrorResponse.parse(response.json()).code;
const setCookies = (response: { headers: Record<string, unknown> }) =>
  [response.headers['set-cookie']].flat().filter((value) => typeof value === 'string');

describe('access levels', () => {
  it('lets an active session through and tells the route who it is', async () => {
    const cookie = await fixture.signIn(userId);

    const response = await get('/api/probe/active', cookie);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ who: 'ana' });
  });

  it('answers 401 UNAUTHORIZED without a cookie', async () => {
    const response = await get('/api/probe/active');

    expect(response.statusCode).toBe(401);
    expect(codeOf(response)).toBe('UNAUTHORIZED');
  });

  it('answers 401 UNAUTHORIZED to a token that is not ours, and to a cookie that is not a token', async () => {
    for (const value of ['A'.repeat(43), 'lixo', '"', '']) {
      const response = await get('/api/probe/active', `${SESSION_COOKIE}=${value}`);

      expect(response.statusCode).toBe(401);
      expect(codeOf(response)).toBe('UNAUTHORIZED');
    }
  });

  it('requires an active session on a route that declares nothing', async () => {
    expect(codeOf(await get('/api/probe/undeclared'))).toBe('UNAUTHORIZED');
    expect((await get('/api/probe/undeclared', await fixture.signIn(userId))).statusCode).toBe(200);
  });

  it('opens a public route to everyone, and still shows it the session when there is one', async () => {
    expect((await get('/api/probe/public')).json()).toEqual({ who: null });
    expect((await get('/api/probe/public', await fixture.signIn(userId))).json()).toEqual({
      who: 'ana',
    });
  });

  it('answers 403 FIRST_ACCESS_REQUIRED to a first-access session on an active route', async () => {
    const response = await get('/api/probe/active', await fixture.signIn(userId, 'first_access'));

    expect(response.statusCode).toBe(403);
    expect(codeOf(response)).toBe('FIRST_ACCESS_REQUIRED');
  });

  it('answers 401 UNAUTHORIZED to a session that waits for the 2FA on an active route', async () => {
    const response = await get('/api/probe/active', await fixture.signIn(userId, 'totp_required'));

    expect(response.statusCode).toBe(401);
    expect(codeOf(response)).toBe('UNAUTHORIZED');
  });

  it('lets each login stage reach only the route of its own stage', async () => {
    const totp = await fixture.signIn(userId, 'totp_required');
    const first = await fixture.signIn(userId, 'first_access');
    const active = await fixture.signIn(userId);

    expect((await get('/api/probe/totp', totp)).statusCode).toBe(200);
    expect((await get('/api/probe/first-access', first)).statusCode).toBe(200);
    expect((await get('/api/probe/totp', first)).statusCode).toBe(401);
    expect((await get('/api/probe/first-access', totp)).statusCode).toBe(401);
    expect((await get('/api/probe/totp', active)).statusCode).toBe(401);
  });

  it('answers 404 to an unknown path, with or without a session', async () => {
    expect((await get('/api/nope')).statusCode).toBe(404);
    expect((await get('/api/nope', await fixture.signIn(userId))).statusCode).toBe(404);
  });
});

describe('expiry', () => {
  it('answers 401 SESSION_EXPIRED after 30 days without use, and clears the cookie', async () => {
    const cookie = await fixture.signIn(userId);
    fixture.clock.advance(30 * DAY);

    const response = await get('/api/probe/active', cookie);

    expect(response.statusCode).toBe(401);
    expect(codeOf(response)).toBe('SESSION_EXPIRED');
    expect(setCookies(response)).toEqual([
      expect.stringMatching(/^__Host-dz_session=;.*Max-Age=0/),
    ]);
  });

  it('keeps the session alive when it is used every 29 days', async () => {
    const cookie = await fixture.signIn(userId);

    for (let round = 0; round < 3; round++) {
      fixture.clock.advance(29 * DAY);
      expect((await get('/api/probe/active', cookie)).statusCode).toBe(200);
    }
  });

  it('writes last_used_at only after 5 minutes, sending the cookie again with it', async () => {
    const cookie = await fixture.signIn(userId);
    const lastUsed = () =>
      fixture.database.client.prepare('SELECT last_used_at AS at FROM sessions').get()?.at;
    const started = lastUsed();

    fixture.clock.advance(4 * MINUTE);
    const soon = await get('/api/probe/active', cookie);
    expect(soon.statusCode).toBe(200);
    expect(setCookies(soon)).toEqual([]);
    expect(lastUsed()).toBe(started);

    fixture.clock.advance(2 * MINUTE);
    const later = await get('/api/probe/active', cookie);
    expect(later.statusCode).toBe(200);
    expect(setCookies(later)).toEqual([
      expect.stringContaining(`${cookie}; Max-Age=${30 * 24 * 60 * 60};`),
    ]);
    expect(lastUsed()).toBe(fixture.clock.now().getTime());
  });

  it('expires a session that waits for the 2FA after 10 minutes and a first access after 30', async () => {
    const totp = await fixture.signIn(userId, 'totp_required');
    const first = await fixture.signIn(userId, 'first_access');

    fixture.clock.advance(10 * MINUTE);
    expect(codeOf(await get('/api/probe/totp', totp))).toBe('SESSION_EXPIRED');
    expect((await get('/api/probe/first-access', first)).statusCode).toBe(200);

    fixture.clock.advance(20 * MINUTE);
    expect(codeOf(await get('/api/probe/first-access', first))).toBe('SESSION_EXPIRED');
  });

  it('refuses a session that was revoked', async () => {
    const cookie = await fixture.signIn(userId);
    await fixture.sessions.revoke(1, 'logout');

    expect(codeOf(await get('/api/probe/active', cookie))).toBe('SESSION_EXPIRED');
  });
});

describe('CSRF', () => {
  it('lets a POST through when it has the header and the right origin', async () => {
    const cookie = await fixture.signIn(userId);

    const response = await post('/api/probe/active', fixture.browserHeaders(cookie));

    expect(response.statusCode).toBe(200);
  });

  it('answers 403 CSRF_REJECTED to a POST without the X-DZ-CSRF header', async () => {
    const cookie = await fixture.signIn(userId);
    const headers = omit(fixture.browserHeaders(cookie), 'x-dz-csrf');

    const response = await post('/api/probe/active', headers);

    expect(response.statusCode).toBe(403);
    expect(codeOf(response)).toBe('CSRF_REJECTED');
  });

  it('answers 403 CSRF_REJECTED to a header with another value', async () => {
    const cookie = await fixture.signIn(userId);

    const response = await post('/api/probe/active', {
      ...fixture.browserHeaders(cookie),
      'x-dz-csrf': '0',
    });

    expect(codeOf(response)).toBe('CSRF_REJECTED');
  });

  it.each([
    ['another site', 'https://evil.example.test'],
    ['the same host on another scheme', 'http://painel.example.test'],
    ['the same host on another port', 'https://painel.example.test:8443'],
    ['a trailing slash', `${TEST_ORIGIN}/`],
    ['the string null', 'null'],
  ])('answers 403 CSRF_REJECTED to an Origin of %s', async (_name, origin) => {
    const cookie = await fixture.signIn(userId);

    const response = await post('/api/probe/active', {
      ...fixture.browserHeaders(cookie),
      origin,
      'sec-fetch-site': 'same-origin',
    });

    expect(response.statusCode).toBe(403);
    expect(codeOf(response)).toBe('CSRF_REJECTED');
  });

  it('accepts a request without Origin when Sec-Fetch-Site says same-origin', async () => {
    const cookie = await fixture.signIn(userId);
    const headers = omit(fixture.browserHeaders(cookie), 'origin');

    const response = await post('/api/probe/active', {
      ...headers,
      'sec-fetch-site': 'same-origin',
    });

    expect(response.statusCode).toBe(200);
  });

  it.each([['cross-site'], ['same-site'], ['none']])(
    'refuses a request without Origin and with Sec-Fetch-Site %s',
    async (site) => {
      const cookie = await fixture.signIn(userId);
      const headers = omit(fixture.browserHeaders(cookie), 'origin');

      const response = await post('/api/probe/active', { ...headers, 'sec-fetch-site': site });

      expect(codeOf(response)).toBe('CSRF_REJECTED');
    },
  );

  it('refuses a request with neither Origin nor Sec-Fetch-Site', async () => {
    const cookie = await fixture.signIn(userId);
    const headers = omit(fixture.browserHeaders(cookie), 'origin');

    expect(codeOf(await post('/api/probe/active', headers))).toBe('CSRF_REJECTED');
  });

  it('also protects the public routes, the login included', async () => {
    const response = await post('/api/probe/public', { cookie: await fixture.signIn(userId) });

    expect(response.statusCode).toBe(403);
    expect(codeOf(response)).toBe('CSRF_REJECTED');
  });

  it('checks the CSRF before the session: a forged POST without a cookie is a 403', async () => {
    const response = await post('/api/probe/active', { origin: 'https://evil.example.test' });

    expect(codeOf(response)).toBe('CSRF_REJECTED');
  });

  it('does not ask a GET for the header or the origin', async () => {
    const response = await get('/api/probe/active', await fixture.signIn(userId));

    expect(response.statusCode).toBe(200);
  });

  it.each(['HEAD', 'OPTIONS'] as const)('does not ask a %s for them either', async (method) => {
    const response = await app.inject({ method, url: '/api/probe/public' });

    expect(response.statusCode).not.toBe(403);
  });

  it.each(['PUT', 'PATCH', 'DELETE'] as const)('asks a %s for them', async (method) => {
    const response = await app.inject({ method, url: '/api/probe/public' });

    expect(response.statusCode).toBe(403);
  });
});

describe('permission by profile', () => {
  const adminOnly = (cookie: string, method: 'GET' | 'POST' = 'POST') =>
    app.inject({
      method,
      url: '/api/probe/admin',
      headers: fixture.browserHeaders(cookie),
      payload: method === 'POST' ? {} : undefined,
    });

  it('lets an Administrator into a route that asks for one', async () => {
    const response = await adminOnly(await fixture.signIn(userId));

    expect(response.statusCode).toBe(200);
  });

  it.each(['GET', 'POST'] as const)(
    'answers 403 PERMISSION_DENIED to an Operator on a %s, before the handler runs',
    async (method) => {
      const operator = fixture.addUser('bia', 'operator');

      const response = await adminOnly(await fixture.signIn(operator), method);

      expect(response.statusCode).toBe(403);
      expect(codeOf(response)).toBe('PERMISSION_DENIED');
      expect(response.json()).toMatchObject({ message: 'Seu perfil não permite fazer isso.' });
    },
  );

  it('lets an Operator into the routes that are open to every profile', async () => {
    const operator = fixture.addUser('bia', 'operator');
    const cookie = await fixture.signIn(operator);

    expect((await get('/api/probe/active', cookie)).statusCode).toBe(200);
    expect((await get('/api/probe/undeclared', cookie)).statusCode).toBe(200);
  });

  it('tells who was denied, with what and where, and still answers 403 if the record fails', async () => {
    const denials: unknown[] = [];
    const recording = buildApp({
      routes: [probeRoutes],
      protection: {
        ...fixture.protection,
        onPermissionDenied: (denial) => {
          denials.push(denial);
          throw new Error('the activity is down');
        },
      },
    });
    const operator = fixture.addUser('bia', 'operator');

    const response = await recording.inject({
      method: 'POST',
      url: '/api/probe/admin',
      headers: fixture.browserHeaders(await fixture.signIn(operator)),
      payload: {},
    });

    expect(response.statusCode).toBe(403);
    expect(denials).toEqual([
      {
        userId: operator,
        method: 'POST',
        route: '/api/probe/admin',
        ip: expect.any(String) as string,
      },
    ]);
    await recording.close();
  });

  it('does not tell the record about an Administrator, nor about a refusal of the session', async () => {
    const denials: unknown[] = [];
    const recording = buildApp({
      routes: [probeRoutes],
      protection: {
        ...fixture.protection,
        onPermissionDenied: (denial) => void denials.push(denial),
      },
    });

    await recording.inject({
      method: 'POST',
      url: '/api/probe/admin',
      headers: fixture.browserHeaders(await fixture.signIn(userId)),
      payload: {},
    });
    await recording.inject({
      method: 'POST',
      url: '/api/probe/admin',
      headers: fixture.browserHeaders(),
      payload: {},
    });

    expect(denials).toEqual([]);
    await recording.close();
  });

  it('refuses to start with a route that changes something and does not say who may use it', async () => {
    const forgetful: FastifyPluginCallbackZod = (instance, _options, done) => {
      instance.post('/api/probe/forgotten', () => ({ ok: true }));
      done();
    };
    const unsafe = buildApp({ routes: [forgetful], protection: fixture.protection });

    await expect(unsafe.ready()).rejects.toThrow(
      /POST \/api\/probe\/forgotten.*config\.permission|config\.permission.*POST \/api\/probe\/forgotten/,
    );
  });

  it('lets a read, a public route and a route of another stage go without the mark', async () => {
    const reads: FastifyPluginCallbackZod = (instance, _options, done) => {
      instance.get('/api/probe/read', () => ({ ok: true }));
      instance.post('/api/probe/public-post', { config: { access: 'public' } }, () => ({}));
      instance.post('/api/probe/totp-post', { config: { access: 'totp_required' } }, () => ({}));
      done();
    };
    const fine = buildApp({ routes: [reads], protection: fixture.protection });

    await expect(fine.ready()).resolves.toBeDefined();
    await fine.close();
  });
});
