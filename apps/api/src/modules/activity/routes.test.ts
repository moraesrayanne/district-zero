import { ActivityPage } from '@dz/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../app/http';
import { createSecurityFixture, type SecurityFixture } from '../../app/test-support';
import { createFakeClock } from '../../platform/clock';
import { createPasswordHasher, createSecretCipher } from '../../platform/crypto';
import { createAuth } from '../auth';
import { createActivityRepository } from './repository';
import { createActivityRoutes } from './routes';
import { createActivityTimeline } from './timeline';

const IP = '203.0.113.77';

let fixture: SecurityFixture;
let cookie: string;
let userId: number;

beforeEach(async () => {
  fixture = createSecurityFixture();
  userId = fixture.addUser('ana');
  cookie = await fixture.signIn(userId);
});

afterEach(() => {
  fixture.cleanup();
});

function createRig() {
  const { db } = fixture.database;
  const repository = createActivityRepository(db);
  const app = buildApp({
    routes: [
      createActivityRoutes({
        timeline: createActivityTimeline({
          repository,
          users: createAuth(db, {
            clock: createFakeClock(),
            activity: { record: vi.fn() },
            hasher: createPasswordHasher(),
            cipher: createSecretCipher(Buffer.alloc(32).toString('base64')),
          }),
          logger: { warn: vi.fn() },
        }),
      }),
    ],
    protection: fixture.protection,
  });
  const get = (url: string, headers: Record<string, string> = { cookie }) =>
    app.inject({ method: 'GET', url, headers });
  return { app, repository, get };
}

async function seed(repository: ReturnType<typeof createActivityRepository>, count: number) {
  for (let n = 1; n <= count; n += 1) {
    await repository.insert({
      at: new Date(Date.parse('2026-03-04T05:00:00.000Z') + n * 1000),
      actorUserId: n % 2 === 0 ? userId : null,
      action: 'server.start',
      details: {},
      ip: IP,
    });
  }
}

describe('GET /api/activity', () => {
  it('answers 401 without a session', async () => {
    const rig = createRig();

    const response = await rig.get('/api/activity', {});

    expect(response.statusCode).toBe(401);
    await rig.app.close();
  });

  it('answers the newest first, with the author, in the contract, and keeps nothing in cache', async () => {
    const rig = createRig();
    await seed(rig.repository, 3);

    const response = await rig.get('/api/activity');

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    const page = ActivityPage.parse(response.json());
    expect(page.items.map((item) => item.id)).toEqual([3, 2, 1]);
    expect(page.items[1]?.author).toEqual({ kind: 'user', id: userId, name: 'ana' });
    expect(page.items[0]?.author).toEqual({ kind: 'system' });
    await rig.app.close();
  });

  it('follows the next cursor to the next page, and the limit says the size', async () => {
    const rig = createRig();
    await seed(rig.repository, 3);

    const first = ActivityPage.parse((await rig.get('/api/activity?limit=2')).json());
    const second = ActivityPage.parse(
      (await rig.get(`/api/activity?limit=2&cursor=${first.nextCursor ?? ''}`)).json(),
    );

    expect(first.items.map((item) => item.id)).toEqual([3, 2]);
    expect(second.items.map((item) => item.id)).toEqual([1]);
    expect(second.nextCursor).toBeNull();
    await rig.app.close();
  });

  it('has no trace of the IP that was recorded, in any page', async () => {
    const rig = createRig();
    await seed(rig.repository, 3);

    const first = await rig.get('/api/activity?limit=2');
    const next = ActivityPage.parse(first.json()).nextCursor;
    const second = await rig.get(`/api/activity?limit=2&cursor=${next}`);

    expect(first.body).not.toContain(IP);
    expect(second.body).not.toContain(IP);
    expect(first.body).not.toMatch(/"ip"/);
    await rig.app.close();
  });

  it.each([
    'limit=0',
    'limit=101',
    'limit=abc',
    'limit=1.5',
    'cursor=not-a-cursor',
    'cursor=',
    'x=1',
  ])('answers 400 for the query %s, without echoing the value', async (query) => {
    const rig = createRig();

    const response = await rig.get(`/api/activity?${query}`);

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
    const value = query.split('=')[1];
    if (value) expect(response.body).not.toContain(value);
    await rig.app.close();
  });
});
