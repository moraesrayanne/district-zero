import { type ChangeIntent, type PendingChange, type SubmitResult } from '@dz/shared';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { FAKE_STEAM_KEY, useSteamServer } from '../../../test/msw/steam';
import { WORKSHOP_FIXTURES } from '../../../test/workshop';
import { AppError } from '../../core/errors/app-error';
import { createFakeClock } from '../../platform/clock';
import { createSteamWorkshop, STEAM_API_URL } from '../../platform/steam/workshop';
import { createWorkshopFiles } from '../../platform/workshop-files';
import { createModsService } from './service';
import { noInstalledSources } from './test-support';

const { server } = useSteamServer();

const ANA = { kind: 'user', id: 1, name: 'Ana' } as const;
const PREFIX = String.fromCharCode(92);
const LIB = '1000000002';
const VEHICLES = '1000000001';
const MAP = '1000000003';
const NOT_DOWNLOADED = '1000000004';
const COPY_OF_LIB = '1000000006';

function iniWith(mods: string[], items: string[], map = 'Muldraugh, KY') {
  return [
    'Password=SYNTHETIC-PASSWORD-1234',
    `Mods=${mods.map((id) => PREFIX + id).join(';')}`,
    `WorkshopItems=${items.join(';')}`,
    `Map=${map}`,
    '',
  ].join('\n');
}

interface World {
  ini?: string;
  pending?: PendingChange[];
  off?: boolean;
  recent?: boolean;
  submit?: (intent: ChangeIntent) => Promise<SubmitResult>;
  recordActivity?: () => Promise<void>;
}

function setup(world: World = {}) {
  const {
    ini = iniWith(['ExampleLib'], [LIB]),
    pending = [],
    off = true,
    recent = true,
    submit,
    recordActivity,
  } = world;
  const submitted = vi.fn(
    submit ??
      ((): Promise<SubmitResult> =>
        Promise.resolve({
          result: off ? 'applied' : 'pending',
          changeId: 9,
          warnings: [],
          ...(off ? { copyCreatedAt: '2026-01-02T12:00:00.000Z' } : {}),
        })),
  );
  const recorded = vi.fn(recordActivity ?? (() => Promise.resolve()));
  const logged = vi.fn();
  const mods = createModsService({
    steam: createSteamWorkshop({ apiKey: FAKE_STEAM_KEY }),
    clock: createFakeClock(),
    ini: { read: () => Promise.resolve(ini) },
    workshopFiles: createWorkshopFiles({
      dir: WORKSHOP_FIXTURES,
      logger: { warn: () => undefined },
    }),
    changes: {
      pending: () => Promise.resolve(pending),
      installsOf: () => Promise.resolve(new Map()),
      submit: (intent) => submitted(intent),
      serverIsOff: () => off,
    },
    backup: {
      hasRecentBackup: () =>
        Promise.resolve({
          recent,
          lastSuccessAt: new Date('2026-01-01T06:03:00Z'),
        }),
    },
    activity: { record: recorded },
    logger: { error: logged },
  });
  return { mods, submitted, recorded, logged };
}

async function failureOf(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error('it did not fail');
}

const remove = (workshopId: string) => ({ actor: ANA, ip: '203.0.113.7', workshopId });

describe('checkRemoval', () => {
  it('says what leaves the file, that nothing blocks, that the backup is recent and that it is written now', async () => {
    const { mods } = setup();

    expect(await mods.checkRemoval(LIB)).toEqual({
      workshopId: LIB,
      title: 'Example Library',
      modIds: ['ExampleLib'],
      blocked: null,
      dependents: [],
      backup: { recent: true, lastSuccessAt: '2026-01-01T06:03:00.000Z' },
      outcome: 'apply_now',
    });
  });

  it('says pending when the server is on', async () => {
    const { mods } = setup({ off: false });

    expect((await mods.checkRemoval(LIB)).outcome).toBe('pending');
  });

  it('blocks the item that provides a map that is in use, listing the map', async () => {
    const { mods } = setup({
      ini: iniWith(['ExampleMap'], [MAP], 'example_map;Muldraugh, KY'),
    });

    expect((await mods.checkRemoval(MAP)).blocked).toEqual({
      reason: 'map_in_use',
      maps: ['example_map'],
    });
  });

  it('does not block an item with maps that are not in Map=', async () => {
    const { mods } = setup({ ini: iniWith(['ExampleMap'], [MAP]) });

    expect((await mods.checkRemoval(MAP)).blocked).toBeNull();
  });

  it('lists the items that ask for a Mod ID of this one, from the mod.info and from the Steam', async () => {
    const { mods } = setup({
      ini: iniWith(['ExampleLib', 'ExampleVehicles'], [LIB, VEHICLES]),
    });

    const check = await mods.checkRemoval(LIB);

    expect(check.dependents).toEqual([{ workshopId: VEHICLES, title: 'Example Vehicle Pack' }]);
  });

  it('lists a dependent that only the page of the Steam tells (the mod is not active)', async () => {
    const { mods } = setup({ ini: iniWith(['ExampleLib'], [LIB, VEHICLES]) });

    expect((await mods.checkRemoval(LIB)).dependents.map((item) => item.workshopId)).toEqual([
      VEHICLES,
    ]);
  });

  it('blocks as map_unknown when the item is not downloaded and the Steam does not answer', async () => {
    server.use(
      http.get(
        `${STEAM_API_URL}/IPublishedFileService/:method/v1/`,
        () => new HttpResponse(null, { status: 500 }),
      ),
    );
    const { mods } = setup({ ini: iniWith([], [NOT_DOWNLOADED]) });

    expect((await mods.checkRemoval(NOT_DOWNLOADED)).blocked).toEqual({ reason: 'map_unknown' });
  });

  it('knows the maps of an item that is not downloaded from the page of the Steam', async () => {
    server.use(
      http.get(`${STEAM_API_URL}/IPublishedFileService/:method/v1/`, () =>
        HttpResponse.json({
          response: {
            publishedfiledetails: [
              {
                publishedfileid: '1000000020',
                result: 1,
                title: 'Example Waiting Map',
                file_description: 'Mod ID: WaitingMap\nMap Folder: waiting_map',
                short_description: '',
                preview_url: '',
                subscriptions: 1,
                time_updated: 1765000000,
                tags: [],
                consumer_appid: 108600,
                file_type: 0,
                visibility: 0,
                banned: false,
              },
            ],
          },
        }),
      ),
    );
    const { mods } = setup({ ini: iniWith([], ['1000000020'], 'waiting_map;Muldraugh, KY') });

    expect((await mods.checkRemoval('1000000020')).blocked).toEqual({
      reason: 'map_in_use',
      maps: ['waiting_map'],
    });
  });

  it('leaves in Mods= the Mod ID that another item also offers', async () => {
    const { mods } = setup({
      ini: iniWith(['ExampleLib'], [LIB, COPY_OF_LIB]),
    });

    expect((await mods.checkRemoval(LIB)).modIds).toEqual([]);
    expect((await mods.checkRemoval(COPY_OF_LIB)).modIds).toEqual([]);
  });

  it('refuses an item that is not in WorkshopItems=', async () => {
    const { mods } = setup();

    const error = await failureOf(mods.checkRemoval('1000000099'));

    expect(error.code).toBe('MOD_NOT_INSTALLED');
  });

  it('refuses an item that has an install or a removal waiting', async () => {
    const waiting: PendingChange = {
      id: 3,
      intent: {
        type: 'mod.remove',
        workshopId: LIB,
        title: 'Example Library',
        modIds: ['ExampleLib'],
        maps: [],
      },
      author: ANA,
      createdAt: '2026-01-01T12:00:00.000Z',
    };
    const { mods } = setup({ pending: [waiting] });

    const error = await failureOf(mods.checkRemoval(LIB));

    expect(error.code).toBe('MOD_HAS_PENDING_CHANGE');
  });
});

describe('removeMod', () => {
  it('hands the removal to the changes with the Mod IDs and the maps, and passes the copy time on', async () => {
    const { mods, submitted } = setup({
      ini: iniWith(['ExampleLib', 'ExampleVehicles'], [LIB, VEHICLES]),
    });

    const result = await mods.removeMod(remove(VEHICLES));

    expect(submitted).toHaveBeenCalledExactlyOnceWith({
      type: 'mod.remove',
      workshopId: VEHICLES,
      title: 'Example Vehicle Pack',
      modIds: ['ExampleVehicles'],
      maps: [],
    });
    expect(result).toEqual({
      result: 'applied',
      changeId: 9,
      warnings: [],
      copyCreatedAt: '2026-01-02T12:00:00.000Z',
      dependents: [],
    });
  });

  it('keeps the removal pending when the server is on', async () => {
    const { mods } = setup({ off: false });

    expect(await mods.removeMod(remove(LIB))).toMatchObject({ result: 'pending' });
  });

  it('removes an item that others depend on, and says who in the answer and in the Atividade', async () => {
    const { mods, recorded } = setup({
      ini: iniWith(['ExampleLib', 'ExampleVehicles'], [LIB, VEHICLES]),
    });

    const result = await mods.removeMod(remove(LIB));

    expect(result.dependents).toEqual([{ workshopId: VEHICLES, title: 'Example Vehicle Pack' }]);
    expect(recorded).toHaveBeenCalledExactlyOnceWith({
      actor: 1,
      action: 'mod.remove',
      ip: '203.0.113.7',
      details: {
        workshopId: LIB,
        title: 'Example Library',
        result: 'applied',
        dependents: [{ workshopId: VEHICLES, title: 'Example Vehicle Pack' }],
        copyCreatedAt: '2026-01-02T12:00:00.000Z',
      },
    });
  });

  it('refuses the item that provides the map in use and creates nothing', async () => {
    const { mods, submitted, recorded } = setup({
      ini: iniWith(['ExampleMap'], [MAP], 'example_map;Muldraugh, KY'),
    });

    const error = await failureOf(mods.removeMod(remove(MAP)));

    expect(error.code).toBe('MOD_PROVIDES_MAP_IN_USE');
    expect(error.details).toEqual({ reason: 'map_in_use', maps: ['example_map'] });
    expect(submitted).not.toHaveBeenCalled();
    expect(recorded).not.toHaveBeenCalled();
  });

  it('refuses when it could not be checked whether the item provides a map', async () => {
    server.use(
      http.get(
        `${STEAM_API_URL}/IPublishedFileService/:method/v1/`,
        () => new HttpResponse(null, { status: 500 }),
      ),
    );
    const { mods, submitted } = setup({ ini: iniWith([], [NOT_DOWNLOADED]) });

    const error = await failureOf(mods.removeMod(remove(NOT_DOWNLOADED)));

    expect(error.code).toBe('MOD_PROVIDES_MAP_IN_USE');
    expect(error.details).toEqual({ reason: 'map_unknown', maps: [] });
    expect(submitted).not.toHaveBeenCalled();
  });

  it('refuses without a recent backup, with the time of the last one', async () => {
    const { mods, submitted } = setup({ recent: false });

    const error = await failureOf(mods.removeMod(remove(LIB)));

    expect(error.code).toBe('NO_RECENT_BACKUP');
    expect(error.details).toEqual({ lastBackupAt: '2026-01-01T06:03:00.000Z' });
    expect(submitted).not.toHaveBeenCalled();
  });

  it('refuses the item that has a change waiting', async () => {
    const waiting: PendingChange = {
      id: 3,
      intent: {
        type: 'mod.install',
        workshopId: LIB,
        title: 'Example Library',
        modIds: ['ExampleLib'],
        maps: [],
        requires: [],
      },
      author: { kind: 'user', id: 2, name: 'Bia' },
      createdAt: '2026-01-01T12:00:00.000Z',
    };
    const { mods, submitted } = setup({ pending: [waiting] });

    const error = await failureOf(mods.removeMod(remove(LIB)));

    expect(error.code).toBe('MOD_HAS_PENDING_CHANGE');
    expect(submitted).not.toHaveBeenCalled();
  });

  it('passes on what the changes refuse', async () => {
    const conflict = new AppError('SERVER_NOT_STOPPED', 'running');
    const { mods } = setup({ submit: () => Promise.reject(conflict) });

    expect(await failureOf(mods.removeMod(remove(LIB)))).toBe(conflict);
  });

  it('is not undone by a line of the Atividade that could not be written', async () => {
    const { mods, logged } = setup({
      recordActivity: () => Promise.reject(new Error('disk full')),
    });

    expect(await mods.removeMod(remove(LIB))).toMatchObject({ result: 'applied' });
    expect(logged).toHaveBeenCalledOnce();
  });

  it('keeps the title inside the limit of the intent and of the Atividade', async () => {
    server.use(
      http.get(`${STEAM_API_URL}/IPublishedFileService/:method/v1/`, () =>
        HttpResponse.json({
          response: {
            publishedfiledetails: [
              {
                publishedfileid: LIB,
                result: 1,
                title: 'T'.repeat(300),
                file_description: '',
                short_description: '',
                preview_url: '',
                subscriptions: 1,
                time_updated: 1765000000,
                tags: [],
                consumer_appid: 108600,
                file_type: 0,
                visibility: 0,
                banned: false,
              },
            ],
          },
        }),
      ),
    );
    const { mods, submitted, recorded } = setup();

    await mods.removeMod(remove(LIB));

    expect(submitted).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'T'.repeat(200) }) as ChangeIntent,
    );
    expect(recorded).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({ title: 'T'.repeat(60) }) as unknown,
      }),
    );
  });
});

describe('the sources of the tests', () => {
  it('has the backup and the Atividade of noInstalledSources as a recent backup and a silent record', async () => {
    expect(await noInstalledSources.backup.hasRecentBackup()).toMatchObject({ recent: true });
    await expect(
      noInstalledSources.activity.record({ actor: 1, action: 'mod.remove', details: {} }),
    ).resolves.toBeUndefined();
  });
});
