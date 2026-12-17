import { PlayerHistoryPage } from '@dz/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app/http';
import { createSecurityFixture, type SecurityFixture } from '../../app/test-support';
import { createPlayerSessionsRepository, type PlayerSessionsRepository } from './repository';
import { createPlayerHistoryRoutes } from './routes';
import { createPlayerHistoryTimeline } from './timeline';

const NOW = new Date('2026-12-10T12:00:00.000Z');
const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;

let fixture: SecurityFixture;
let cookie: string;
let repository: PlayerSessionsRepository;

beforeEach(async () => {
  fixture = createSecurityFixture();
  fixture.clock.set(NOW);
  cookie = await fixture.signIn(fixture.addUser('ana'));
  repository = createPlayerSessionsRepository(fixture.database.db);
});

afterEach(() => {
  fixture.cleanup();
});

function get(url: string, headers: Record<string, string> = { cookie }) {
  const app = buildApp({
    routes: [
      createPlayerHistoryRoutes({
        timeline: createPlayerHistoryTimeline({ sessions: repository, clock: fixture.clock }),
      }),
    ],
    protection: fixture.protection,
  });
  return app.inject({ method: 'GET', url, headers }).finally(() => app.close());
}

const ago = (ms: number) => new Date(NOW.getTime() - ms);

async function visit(name: string, joinedAgo: number, leftAgo?: number) {
  await repository.open({ name, joinedAt: ago(joinedAgo) });
  if (leftAgo !== undefined) await repository.close({ name, leftAt: ago(leftAgo) });
}

describe('GET /api/players/history', () => {
  it('answers 401 without a session', async () => {
    const response = await get('/api/players/history', {});

    expect(response.statusCode).toBe(401);
  });

  it('answers who came in and when, in the shape of the contract, newest first', async () => {
    await visit('Jogador1', 5 * HOUR_MS, 4 * HOUR_MS);
    await visit('Jogador2', HOUR_MS);

    const response = await get('/api/players/history');

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(PlayerHistoryPage.parse(response.json())).toEqual({
      items: [
        { name: 'Jogador2', joinedAt: ago(HOUR_MS).toISOString(), leftAt: null },
        {
          name: 'Jogador1',
          joinedAt: ago(5 * HOUR_MS).toISOString(),
          leftAt: ago(4 * HOUR_MS).toISOString(),
        },
      ],
      nextCursor: null,
      serverNow: NOW.toISOString(),
      retentionDays: 90,
    });
  });

  it('goes back 7 days by default and as far as asked, up to the retention', async () => {
    await visit('Jogador1', 3 * DAY_MS, 3 * DAY_MS - HOUR_MS);
    await visit('Jogador2', 20 * DAY_MS, 20 * DAY_MS - HOUR_MS);

    const week = await get('/api/players/history');
    const month = await get('/api/players/history?days=30');

    expect(week.json<PlayerHistoryPage>().items.map((item) => item.name)).toEqual(['Jogador1']);
    expect(month.json<PlayerHistoryPage>().items.map((item) => item.name)).toEqual([
      'Jogador1',
      'Jogador2',
    ]);
    expect((await get('/api/players/history?days=91')).statusCode).toBe(400);
  });

  it('pages with an opaque cursor until the last page says there is no more', async () => {
    for (let n = 1; n <= 5; n += 1) await visit(`Jogador${n}`, n * HOUR_MS, n * HOUR_MS - 60_000);

    const first = (await get('/api/players/history?limit=2')).json<PlayerHistoryPage>();
    const second = (
      await get(`/api/players/history?limit=2&cursor=${first.nextCursor ?? ''}`)
    ).json<PlayerHistoryPage>();
    const third = (
      await get(`/api/players/history?limit=2&cursor=${second.nextCursor ?? ''}`)
    ).json<PlayerHistoryPage>();

    const all = [...first.items, ...second.items, ...third.items].map((item) => item.name);
    expect(all).toEqual(['Jogador1', 'Jogador2', 'Jogador3', 'Jogador4', 'Jogador5']);
    expect([
      first.nextCursor === null,
      second.nextCursor === null,
      third.nextCursor === null,
    ]).toEqual([false, false, true]);
  });

  it('refuses a cursor that the API did not make, and any filter by name', async () => {
    expect((await get('/api/players/history?cursor=abc')).statusCode).toBe(400);
    expect((await get('/api/players/history?name=Jogador1')).statusCode).toBe(400);
    expect((await get('/api/players/history?limit=500')).statusCode).toBe(400);
  });

  it('has no SteamID, IP or position anywhere in the answer', async () => {
    await visit('Jogador1', HOUR_MS, HOUR_MS - 60_000);

    const response = await get('/api/players/history');

    expect(response.body).not.toMatch(/\d{15,}/);
    expect(response.body).not.toMatch(/steam|\bip\b|position/i);
    expect(Object.keys(response.json<PlayerHistoryPage>().items[0] ?? {}).sort()).toEqual([
      'joinedAt',
      'leftAt',
      'name',
    ]);
  });

  it('answers an empty page, not an error, when nobody came', async () => {
    const response = await get('/api/players/history');

    expect(response.json()).toMatchObject({ items: [], nextCursor: null });
  });
});
