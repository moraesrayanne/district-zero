import { AlertsResponse } from '@dz/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app/http';
import { createSecurityFixture, type SecurityFixture } from '../../app/test-support';
import { activity as activityTable, alertAcks } from '../../platform/db/schema';
import { createAlertsRoutes } from './routes';
import { createAlertsFixture, failedStatus } from './test-support';

let security: SecurityFixture;
let sources: ReturnType<typeof createAlertsFixture>;
let app: ReturnType<typeof buildApp>;
let ana: number;
let bia: number;
let anaCookie: string;
let biaCookie: string;

beforeEach(async () => {
  security = createSecurityFixture();
  ana = security.addUser('ana');
  bia = security.addUser('bia');
  anaCookie = await security.signIn(ana);
  biaCookie = await security.signIn(bia);
  sources = createAlertsFixture(security.database.db, security.clock);
  app = buildApp({
    routes: [createAlertsRoutes({ alerts: sources.alerts })],
    protection: security.protection,
  });
  await app.ready();
});
afterEach(async () => {
  await app.close();
  security.cleanup();
});

const key = failedStatus().occurrenceKey as string;
const get = (cookie?: string) =>
  app.inject({ method: 'GET', url: '/api/alerts', headers: cookie ? { cookie } : {} });
const ack = (id: string, cookie: string) =>
  app.inject({
    method: 'POST',
    url: `/api/alerts/${encodeURIComponent(id)}/ack`,
    headers: security.browserHeaders(cookie),
  });

describe('GET /api/alerts', () => {
  it('needs a session', async () => {
    expect((await get()).statusCode).toBe(401);
  });

  it('answers the list, in the contract, and does not let the browser keep it', async () => {
    sources.state.backup = failedStatus();
    sources.state.pending = [{ author: { kind: 'user', id: ana, name: 'ana' } }];

    const response = await get(anaCookie);

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    const body = AlertsResponse.parse(response.json());
    expect(body.alerts.map(({ kind }) => kind)).toEqual(['backup.failed', 'changes.pending']);
    expect(body.alerts[0]).toMatchObject({
      id: key,
      data: { reason: 'restic_failed', lastSuccessAt: '2026-12-08T06:05:00.000Z' },
    });
  });
});

describe('POST /api/alerts/:id/ack', () => {
  beforeEach(() => {
    sources.state.backup = failedStatus();
  });

  it('needs a session and the header of the CSRF protection', async () => {
    const noSession = await app.inject({
      method: 'POST',
      url: `/api/alerts/${encodeURIComponent(key)}/ack`,
      headers: security.browserHeaders(),
    });
    const noCsrf = await app.inject({
      method: 'POST',
      url: `/api/alerts/${encodeURIComponent(key)}/ack`,
      headers: { cookie: anaCookie },
    });

    expect(noSession.statusCode).toBe(401);
    expect(noCsrf.statusCode).toBe(403);
  });

  it('hides the failure for both, and the Atividade says who did it', async () => {
    const response = await ack(key, anaCookie);

    expect(response.statusCode).toBe(204);
    expect(AlertsResponse.parse((await get(biaCookie)).json()).alerts).toEqual([]);
    expect(await security.database.db.select().from(alertAcks)).toMatchObject([
      { alertId: key, userId: ana },
    ]);
    expect(await security.database.db.select().from(activityTable)).toMatchObject([
      { actorUserId: ana, action: 'alert.acknowledged', details: { alertId: key } },
    ]);
  });

  it('answers 204 to the other person marking again, with no new record', async () => {
    await ack(key, anaCookie);
    const again = await ack(key, biaCookie);

    expect(again.statusCode).toBe(204);
    expect(await security.database.db.select().from(alertAcks)).toHaveLength(1);
    expect(await security.database.db.select().from(activityTable)).toHaveLength(1);
  });

  it('refuses the pending changes with 409, and an alert that is not on with 404', async () => {
    sources.state.pending = [{ author: { kind: 'user', id: ana, name: 'ana' } }];

    expect((await ack('changes.pending', anaCookie)).statusCode).toBe(409);
    expect((await ack('run:2020-01-01T00:00:00.000Z', anaCookie)).statusCode).toBe(404);
  });

  it('refuses an id that is not a key, before it reaches the database', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/alerts/not%20a%20key/ack',
      headers: security.browserHeaders(anaCookie),
    });

    expect(response.statusCode).toBe(400);
  });
});
