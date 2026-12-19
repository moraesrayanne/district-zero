import { PlayersResponse, type OnlinePlayers } from '@dz/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app/http';
import { createPlayersRoutes } from './routes';

const apps: { close(): Promise<undefined> }[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
});

async function get(value: OnlinePlayers) {
  const app = buildApp({ routes: [createPlayersRoutes({ players: { current: () => value } })] });
  apps.push(app);
  return app.inject({ method: 'GET', url: '/api/players' });
}

describe('GET /api/players', () => {
  it('answers the list in the shape of the contract, without a SteamID', async () => {
    const response = await get({
      certainty: 'known',
      players: [{ name: 'Jogador1', since: '2026-12-05T20:26:10.000Z' }],
      emptySince: null,
      checkedAt: '2026-12-05T20:30:00.000Z',
    });

    expect(response.statusCode).toBe(200);
    expect(PlayersResponse.parse(response.json())).toMatchObject({ certainty: 'known' });
    expect(response.body).not.toMatch(/\d{15,}/);
  });

  it('answers the reason when it does not know, and no list', async () => {
    const response = await get({
      certainty: 'unknown',
      reason: 'LOG_UNREADABLE',
      checkedAt: '2026-12-05T20:30:00.000Z',
    });

    expect(response.json()).toEqual({
      certainty: 'unknown',
      reason: 'LOG_UNREADABLE',
      checkedAt: '2026-12-05T20:30:00.000Z',
    });
  });
});
