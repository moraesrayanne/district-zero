import { AutoShutdownResponse, ErrorResponse } from '@dz/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app/http';
import { createSecurityFixture, type SecurityFixture } from '../../app/test-support';
import { activity as activityTable } from '../../platform/db/schema';
import { createAutoShutdownRoutes } from './routes';
import { createSettingsFixture } from './test-support';

let security: SecurityFixture;
let fixture: ReturnType<typeof createSettingsFixture>;
let app: ReturnType<typeof buildApp>;
let ana: number;
let cookie: string;

beforeEach(async () => {
  security = createSecurityFixture();
  ana = security.addUser('ana');
  cookie = await security.signIn(ana);
  fixture = createSettingsFixture(security.database.db, security.clock);
  app = buildApp({
    routes: [createAutoShutdownRoutes({ autoShutdown: fixture.autoShutdown })],
    protection: security.protection,
  });
  await app.ready();
});
afterEach(async () => {
  await app.close();
  security.cleanup();
});

const get = (headers: Record<string, string> = {}) =>
  app.inject({ method: 'GET', url: '/api/auto-shutdown', headers });
const put = (payload: unknown, headers: Record<string, string>) =>
  app.inject({ method: 'PUT', url: '/api/auto-shutdown', headers, payload: payload as object });

describe('GET /api/auto-shutdown', () => {
  it('needs a session', async () => {
    expect((await get()).statusCode).toBe(401);
  });

  it('refuses a session that is still waiting for the code', async () => {
    const pending = await security.signIn(ana, 'totp_required');

    expect((await get({ cookie: pending })).statusCode).toBe(401);
  });

  it('answers the state in the contract and does not let the browser keep it', async () => {
    const response = await get({ cookie });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(AutoShutdownResponse.parse(response.json())).toEqual({
      settings: { enabled: false, minutes: 30 },
      status: { phase: 'off' },
      lastIdleStopAt: null,
      serverNow: security.clock.now().toISOString(),
    });
  });
});

describe('PUT /api/auto-shutdown', () => {
  it('needs a session', async () => {
    const response = await put({ enabled: true }, security.browserHeaders());

    expect(response.statusCode).toBe(401);
  });

  it('needs the header of the CSRF protection', async () => {
    const response = await put({ enabled: true }, { cookie });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: 'CSRF_REJECTED' });
  });

  it('saves a valid change, answers the new state and records who did it', async () => {
    const response = await put({ enabled: true, minutes: 45 }, security.browserHeaders(cookie));

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(AutoShutdownResponse.parse(response.json()).settings).toEqual({
      enabled: true,
      minutes: 45,
    });
    expect(fixture.published).toHaveLength(1);
    const records = await security.database.db.select().from(activityTable);
    expect(records).toMatchObject([{ actorUserId: ana, action: 'autoshutdown.changed' }]);
    expect(records[0]?.ip).toEqual(expect.any(String));
  });

  it('answers 200 with the state and no effect when the values repeat', async () => {
    await put({ minutes: 45 }, security.browserHeaders(cookie));

    const response = await put({ minutes: 45 }, security.browserHeaders(cookie));

    expect(response.statusCode).toBe(200);
    expect(fixture.published).toHaveLength(1);
    expect(await security.database.db.select().from(activityTable)).toHaveLength(1);
  });

  it('does not ask for the password', async () => {
    const response = await put({ enabled: true }, security.browserHeaders(cookie));

    expect(response.statusCode).toBe(200);
  });

  it.each([
    [{ minutes: 5 }, { field: 'minutes', reason: 'out_of_range' }],
    [{ minutes: 12 }, { field: 'minutes', reason: 'not_a_step' }],
    [{ enabled: 'yes' }, { field: 'enabled', reason: 'wrong_type' }],
    [{ delay: 30 }, { field: 'body', reason: 'unknown_key' }],
    [{}, { field: 'body', reason: 'empty' }],
  ])('answers 400 AUTO_SHUTDOWN_INVALID for %j', async (body, details) => {
    const response = await put(body, security.browserHeaders(cookie));

    expect(response.statusCode).toBe(400);
    expect(ErrorResponse.parse(response.json())).toMatchObject({
      code: 'AUTO_SHUTDOWN_INVALID',
      details,
    });
    expect(await security.database.db.select().from(activityTable)).toEqual([]);
  });

  it('does not echo the value that was refused', async () => {
    const response = await put({ minutes: 123456 }, security.browserHeaders(cookie));

    expect(response.body).not.toContain('123456');
  });
});
