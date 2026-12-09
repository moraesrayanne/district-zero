import { ErrorResponse, WorkshopItemDetails, WorkshopSearchResult } from '@dz/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FAKE_STEAM_KEY, useSteamServer } from '../../../test/msw/steam';
import { buildApp } from '../../app/http';
import { createSecurityFixture, type SecurityFixture } from '../../app/test-support';
import { createFakeClock } from '../../platform/clock';
import { createSteamWorkshop } from '../../platform/steam/workshop';
import { createModsRoutes } from './routes';
import { createModsService } from './service';

const { calls } = useSteamServer();

let fixture: SecurityFixture;
let cookie: string;
let app: ReturnType<typeof buildApp>;

function open(apiKey: string | null) {
  const mods = createModsService({
    steam: createSteamWorkshop({ apiKey }),
    clock: createFakeClock(),
  });
  app = buildApp({ routes: [createModsRoutes({ mods })], protection: fixture.protection });
}

beforeEach(async () => {
  fixture = createSecurityFixture();
  cookie = await fixture.signIn(fixture.addUser('ana'));
  open(FAKE_STEAM_KEY);
});
afterEach(async () => {
  await app.close();
  fixture.cleanup();
});
const get = (url: string, headers: Record<string, string> = { cookie }) =>
  app.inject({ method: 'GET', url, headers });

describe('GET /api/mods/workshop', () => {
  it('answers the list in the contract, never stored by the browser', async () => {
    const response = await get('/api/mods/workshop?q=vehicle&sort=popular&page=2&perPage=5');

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(WorkshopSearchResult.parse(response.json())).toMatchObject({
      total: 3,
      page: 2,
      perPage: 5,
    });
    expect(calls[0]?.searchParams.get('search_text')).toBe('vehicle');
  });

  it('uses the defaults for what is left out', async () => {
    const response = await get('/api/mods/workshop');

    expect(WorkshopSearchResult.parse(response.json())).toMatchObject({ page: 1, perPage: 20 });
    expect(calls[0]?.searchParams.get('query_type')).toBe('12');
  });

  it.each([
    'perPage=101',
    'perPage=0',
    'page=0',
    'page=abc',
    'sort=best',
    `q=${'a'.repeat(101)}`,
    'unknown=1',
  ])('refuses %s with VALIDATION_ERROR, without calling the Steam', async (query) => {
    const response = await get(`/api/mods/workshop?${query}`);

    expect(response.statusCode).toBe(400);
    expect(ErrorResponse.parse(response.json()).code).toBe('VALIDATION_ERROR');
    expect(calls).toEqual([]);
  });

  it('answers 401 without a session', async () => {
    expect((await get('/api/mods/workshop', {})).statusCode).toBe(401);
    expect(calls).toEqual([]);
  });

  it('answers 502 STEAM_UNAVAILABLE with nothing of the key when there is none configured', async () => {
    await app.close();
    open(null);

    const response = await get('/api/mods/workshop');

    expect(response.statusCode).toBe(502);
    expect(ErrorResponse.parse(response.json()).code).toBe('STEAM_UNAVAILABLE');
    expect(response.body).not.toContain(FAKE_STEAM_KEY);
  });
});

describe('GET /api/mods/workshop/:workshopId', () => {
  it('answers the details with the Mod IDs and the required items', async () => {
    const response = await get('/api/mods/workshop/1000000001');

    expect(response.statusCode).toBe(200);
    expect(WorkshopItemDetails.parse(response.json())).toMatchObject({
      workshopId: '1000000001',
      modIds: ['ExampleVehicles', 'ExampleVehiclesTrailers'],
      requiredItems: [
        { workshopId: '1000000002', title: 'Example Library' },
        { workshopId: '1000000009', title: null },
      ],
    });
  });

  it('refuses an id that is not made of digits', async () => {
    const response = await get('/api/mods/workshop/12ab');

    expect(response.statusCode).toBe(400);
    expect(calls).toEqual([]);
  });

  it.each([
    ['1000000004', 'collection'],
    ['1000000005', 'other_app'],
    ['1000000099', 'unavailable'],
  ])('answers 404 for %s with the reason %s', async (id, reason) => {
    const response = await get(`/api/mods/workshop/${id}`);

    expect(response.statusCode).toBe(404);
    expect(ErrorResponse.parse(response.json())).toMatchObject({
      code: 'WORKSHOP_ITEM_NOT_FOUND',
      details: { reason },
    });
  });
});
