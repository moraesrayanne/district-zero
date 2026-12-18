import {
  ErrorResponse,
  InstallCheckResponse,
  InstallModResponse,
  InstalledModsResponse,
  WorkshopItemDetails,
  WorkshopSearchResult,
} from '@dz/shared';
import { fileURLToPath } from 'node:url';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FAKE_STEAM_KEY, useSteamServer } from '../../../test/msw/steam';
import { WORKSHOP_FIXTURES } from '../../../test/workshop';
import { buildApp } from '../../app/http';
import { createSecurityFixture, type SecurityFixture } from '../../app/test-support';
import { AppError } from '../../core/errors/app-error';
import { createFakePasswordConfirmation } from '../auth';
import { createFakeClock } from '../../platform/clock';
import { createSteamWorkshop, STEAM_API_URL } from '../../platform/steam/workshop';
import { createWorkshopFiles } from '../../platform/workshop-files';
import { createModsRoutes } from './routes';
import { createModsService } from './service';
import { createInstalledVersionReader, type InstalledVersionSource } from './workshop-registry';
import { noInstalledSources } from './test-support';

const { server, calls } = useSteamServer();

let fixture: SecurityFixture;
let cookie: string;
let app: ReturnType<typeof buildApp>;

function open(
  apiKey: string | null,
  installed: Partial<typeof noInstalledSources> & {
    installedVersions?: InstalledVersionSource;
  } = {},
) {
  const mods = createModsService({
    ...noInstalledSources,
    ...installed,
    steam: createSteamWorkshop({ apiKey }),
    clock: createFakeClock(),
  });
  app = buildApp({
    routes: [createModsRoutes({ mods, passwordConfirmation: createFakePasswordConfirmation() })],
    protection: fixture.protection,
  });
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

describe('GET /api/mods', () => {
  const SECRET = 'SYNTHETIC-PASSWORD-1234';
  const ini = [
    `Password=${SECRET}`,
    'Mods=ExampleLib',
    'WorkshopItems=1000000002',
    'Map=Muldraugh, KY',
    '',
  ].join('\n');
  const withFiles = (text: string | Error) => ({
    ini: { read: () => (text instanceof Error ? Promise.reject(text) : Promise.resolve(text)) },
    workshopFiles: createWorkshopFiles({
      dir: WORKSHOP_FIXTURES,
      logger: { warn: () => undefined },
    }),
  });

  it('answers the installed items in the contract and nothing else of the file', async () => {
    await app.close();
    open(FAKE_STEAM_KEY, withFiles(ini));

    const response = await get('/api/mods');

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(InstalledModsResponse.parse(response.json())).toMatchObject({
      items: [{ workshopId: '1000000002', title: 'Example Library', modIds: ['ExampleLib'] }],
      withoutItem: [],
      warnings: [],
    });
    expect(response.body).not.toContain(SECRET);
  });

  it('answers 503 INSTALLED_MODS_UNAVAILABLE when the file cannot be read', async () => {
    await app.close();
    open(
      FAKE_STEAM_KEY,
      withFiles(new AppError('INI_UNREADABLE', 'The serverIni could not be read')),
    );

    const response = await get('/api/mods');

    expect(response.statusCode).toBe(503);
    expect(ErrorResponse.parse(response.json()).code).toBe('INSTALLED_MODS_UNAVAILABLE');
  });

  it('answers 401 without a session', async () => {
    expect((await get('/api/mods', {})).statusCode).toBe(401);
  });

  it('refuses a query it does not know', async () => {
    expect((await get('/api/mods?path=/etc')).statusCode).toBe(400);
  });
});

describe('GET /api/mods: the update notice, from the synthetic registry of the SteamCMD', () => {
  const ini = [
    'Mods=',
    'WorkshopItems=1000000001;1000000002;1000000003',
    'Map=Muldraugh, KY',
    '',
  ].join('\n');
  const STEAMAPPS = fileURLToPath(new URL('../../../test/fixtures/steamapps', import.meta.url));

  async function noticesOf() {
    await app.close();
    open(FAKE_STEAM_KEY, {
      ini: { read: () => Promise.resolve(ini) },
      workshopFiles: createWorkshopFiles({
        dir: WORKSHOP_FIXTURES,
        logger: { warn: () => undefined },
      }),
      installedVersions: createInstalledVersionReader({
        dir: STEAMAPPS,
        logger: { warn: () => undefined },
      }),
    });
    const response = await get('/api/mods');
    expect(response.statusCode).toBe(200);
    const body = InstalledModsResponse.parse(response.json());
    return body.items.map((item) => [item.workshopId, item.updateAvailable]);
  }

  it('says true for the mod the author published after the installed version, false for the others', async () => {
    expect(await noticesOf()).toEqual([
      ['1000000001', false],
      ['1000000002', true],
      ['1000000003', false],
    ]);
  });

  it('says nothing (null) for every mod when the Steam is down, and still lists them', async () => {
    server.use(
      http.get(
        `${STEAM_API_URL}/IPublishedFileService/:method/v1/`,
        () => new HttpResponse(null, { status: 500 }),
      ),
    );

    expect(await noticesOf()).toEqual([
      ['1000000001', null],
      ['1000000002', null],
      ['1000000003', null],
    ]);
  });
});

describe('POST /api/mods', () => {
  const submitted: unknown[] = [];
  const install = (body: unknown, headers = fixture.browserHeaders(cookie)) =>
    app.inject({ method: 'POST', url: '/api/mods', headers, payload: body as object });
  const valid = { workshopId: '1000000002', modIds: ['ExampleLib'], mapFolders: [] };

  beforeEach(async () => {
    submitted.length = 0;
    await app.close();
    open(FAKE_STEAM_KEY, {
      changes: {
        ...noInstalledSources.changes,
        submit: (intent) => {
          submitted.push(intent);
          return Promise.resolve({ result: 'pending', changeId: 5, warnings: [] });
        },
      },
    });
  });

  it('creates the intent and answers what the changes answered, plus the missing items', async () => {
    const response = await install(valid);

    expect(response.statusCode).toBe(200);
    expect(InstallModResponse.parse(response.json())).toEqual({
      result: 'pending',
      changeId: 5,
      warnings: [],
      missingDependencies: [],
    });
    expect(submitted).toEqual([
      {
        type: 'mod.install',
        workshopId: '1000000002',
        title: 'Example Library',
        modIds: ['ExampleLib'],
        maps: [],
        requires: [],
      },
    ]);
  });

  it.each([
    ['a Mod ID with a semicolon', { ...valid, modIds: ['a;b'] }],
    ['a Mod ID with a line break', { ...valid, modIds: ['a\nb'] }],
    ['no Mod ID', { ...valid, modIds: [] }],
    ['a Workshop ID that is not digits', { ...valid, workshopId: '12ab' }],
    ['a field it does not know', { ...valid, path: '/etc' }],
  ])('refuses %s with VALIDATION_ERROR, creating nothing', async (_name, body) => {
    const response = await install(body);

    expect(response.statusCode).toBe(400);
    expect(ErrorResponse.parse(response.json()).code).toBe('VALIDATION_ERROR');
    expect(submitted).toEqual([]);
    expect(calls).toEqual([]);
  });

  it('answers 409 MISSING_DEPENDENCIES with the list in the details', async () => {
    const response = await install({
      ...valid,
      workshopId: '1000000001',
      modIds: ['ExampleVehicles'],
    });

    expect(response.statusCode).toBe(409);
    expect(ErrorResponse.parse(response.json())).toMatchObject({
      code: 'MISSING_DEPENDENCIES',
      details: { items: [{ workshopId: '1000000002' }, { workshopId: '1000000009' }] },
    });
  });

  it('answers 401 without a session and 403 without the CSRF headers', async () => {
    expect((await install(valid, fixture.browserHeaders())).statusCode).toBe(401);
    expect((await install(valid, { cookie })).statusCode).toBe(403);
    expect(submitted).toEqual([]);
  });
});

describe('GET /api/mods/workshop/:workshopId/install-check', () => {
  it('answers what would happen, in the contract, and creates nothing', async () => {
    const response = await get('/api/mods/workshop/1000000001/install-check');

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(InstallCheckResponse.parse(response.json())).toMatchObject({
      alreadyInstalled: false,
      outcome: 'apply_now',
      otherUsersPending: [],
      missingDependencies: [{ workshopId: '1000000002' }, { workshopId: '1000000009' }],
    });
  });

  it('answers 404 with the reason for a collection, and 400 for a bad id', async () => {
    const collection = await get('/api/mods/workshop/1000000004/install-check');
    const bad = await get('/api/mods/workshop/12ab/install-check');

    expect(collection.statusCode).toBe(404);
    expect(bad.statusCode).toBe(400);
  });

  it('answers 401 without a session', async () => {
    expect((await get('/api/mods/workshop/1000000002/install-check', {})).statusCode).toBe(401);
  });
});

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
      description: expect.stringContaining('[h1]Example Vehicle Pack[/h1]') as string,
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
