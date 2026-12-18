import { type ChangeIntent, type ModInstallIntent, type ModStatus } from '@dz/shared';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { FAKE_STEAM_KEY, useSteamServer } from '../../../test/msw/steam';
import { WORKSHOP_FIXTURES } from '../../../test/workshop';
import { AppError } from '../../core/errors/app-error';
import { createFakeClock } from '../../platform/clock';
import { createSteamWorkshop, STEAM_API_URL } from '../../platform/steam/workshop';
import { createWorkshopFiles } from '../../platform/workshop-files';
import { type ModLoadResults } from './ports';
import { type InstalledVersionSource } from './workshop-registry';
import { createModsService } from './service';
import { noInstalledSources } from './test-support';

const { server, calls } = useSteamServer();

const PREFIX = String.fromCharCode(92);
const SECRET = 'SYNTHETIC-PASSWORD-1234';

// The district.ini of a server: the three lines the panel reads, among others it must not look at.
function iniWith({
  mods = [],
  items = [],
  map = ['Muldraugh, KY'],
}: {
  mods?: string[];
  items?: string[];
  map?: string[];
} = {}) {
  return [
    'PublicName=Synthetic',
    `Password=${SECRET}`,
    `RCONPassword=${SECRET}`,
    `Mods=${mods.map((id) => PREFIX + id).join(';')}`,
    `WorkshopItems=${items.join(';')}`,
    `Map=${map.join(';')}`,
    '',
  ].join('\n');
}

const install = (workshopId: string, extra: Partial<ModInstallIntent> = {}): ModInstallIntent => ({
  type: 'mod.install',
  workshopId,
  title: `Chosen ${workshopId}`,
  modIds: [`Chosen${workshopId}`],
  maps: [],
  requires: [],
  ...extra,
});

interface World {
  ini?: string | Error;
  pending?: ChangeIntent[];
  installs?: ModInstallIntent[];
  loadResults?: ModLoadResults;
  installedVersions?: InstalledVersionSource;
  apiKey?: string | null;
}

function setup(world: World = {}) {
  const {
    ini = iniWith(),
    pending = [],
    installs = [],
    loadResults,
    installedVersions,
    apiKey = FAKE_STEAM_KEY,
  } = world;
  return createModsService({
    steam: createSteamWorkshop({ apiKey }),
    clock: createFakeClock(),
    backup: noInstalledSources.backup,
    activity: noInstalledSources.activity,
    ini: {
      read: () => (ini instanceof Error ? Promise.reject(ini) : Promise.resolve(ini)),
    },
    workshopFiles: createWorkshopFiles({
      dir: WORKSHOP_FIXTURES,
      logger: { warn: () => undefined },
    }),
    changes: {
      pending: () =>
        Promise.resolve(
          pending.map((intent, index) => ({
            id: index + 1,
            intent,
            author: { kind: 'user' as const, id: 1, name: 'Ana' },
            createdAt: '2026-12-09T12:00:00.000Z',
          })),
        ),
      installsOf: () =>
        Promise.resolve(new Map(installs.map((intent) => [intent.workshopId, intent]))),
      submit: () => Promise.reject(new Error('not used')),
      serverIsOff: () => true,
    },
    ...(loadResults ? { loadResults } : {}),
    ...(installedVersions ? { installedVersions } : {}),
  });
}

const itemOf = async (world: World, workshopId: string) => {
  const { items } = await setup(world).listInstalled();
  const item = items.find((entry) => entry.workshopId === workshopId);
  if (!item) throw new Error(`no item ${workshopId}`);
  return item;
};

describe('listInstalled', () => {
  it('shows a downloaded item with its title, Mod IDs, maps and image, and one not downloaded as pending', async () => {
    const ini = iniWith({
      mods: ['ExampleMap', 'ExampleLib', 'FutureMod'],
      items: ['1000000003', '1000000002', '1000000011'],
      map: ['example_map', 'Muldraugh, KY'],
    });
    const installs = [install('1000000011', { modIds: ['FutureMod'], maps: ['future_map'] })];

    const { items, warnings, withoutItem } = await setup({ ini, installs }).listInstalled();

    expect(items.map((item) => item.workshopId)).toEqual([
      '1000000003',
      '1000000002',
      '1000000011',
    ]);
    expect(items[0]).toMatchObject({
      title: 'Example Map',
      previewUrl: expect.stringContaining('images.steamusercontent.com') as string,
      modIds: ['ExampleMap'],
      availableModIds: [],
      maps: ['example_map', 'example_town'],
      mapInUse: ['example_map'],
      requires: ['ExampleLib'],
      missingRequires: [],
      status: 'unchecked',
      pending: null,
    });
    expect(items[2]).toMatchObject({
      title: 'Chosen 1000000011',
      modIds: ['FutureMod'],
      maps: ['future_map'],
      status: 'pending_download',
    });
    expect(warnings).toEqual([]);
    expect(withoutItem).toEqual([]);
  });

  it('keeps the order of the line of Mods= for the active ones', async () => {
    const ini = iniWith({
      mods: ['ExampleVehiclesTrailers', 'ExampleVehicles'],
      items: ['1000000001'],
    });

    expect((await itemOf({ ini }, '1000000001')).modIds).toEqual([
      'ExampleVehiclesTrailers',
      'ExampleVehicles',
    ]);
  });

  it('takes the mod.info of the highest version folder', async () => {
    const ini = iniWith({ mods: ['ExampleVehiclesTrailers'], items: ['1000000001'] });

    const item = await itemOf({ ini }, '1000000001');

    expect(item.modIds).toEqual(['ExampleVehiclesTrailers']);
    expect(item.availableModIds).toEqual(['ExampleVehicles']);
  });

  it('warns of a requirement that is not active, once for each Mod ID', async () => {
    const ini = iniWith({
      mods: ['ExampleVehicles', 'ExampleVehiclesTrailers'],
      items: ['1000000001'],
    });

    const { items, warnings } = await setup({ ini }).listInstalled();

    expect(items[0]?.requires).toEqual(['ExampleLib', 'ExampleMissing']);
    expect(items[0]?.missingRequires).toEqual(['ExampleLib', 'ExampleMissing']);
    expect(warnings).toEqual([
      { code: 'missing_dependency', workshopId: '1000000001', modId: 'ExampleLib' },
      { code: 'missing_dependency', workshopId: '1000000001', modId: 'ExampleMissing' },
    ]);
  });

  it('does not warn of a requirement an install that waits will bring', async () => {
    const ini = iniWith({ mods: ['ExampleMap'], items: ['1000000003'] });
    const pending = [install('1000000002', { modIds: ['ExampleLib'] })];

    const { items, warnings } = await setup({ ini, pending }).listInstalled();

    expect(items[0]?.missingRequires).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it('shows a Mod ID that no item offers apart, without an item to remove', async () => {
    const ini = iniWith({ mods: ['HandEdited', 'ExampleLib'], items: ['1000000002'] });

    const { items, withoutItem } = await setup({ ini }).listInstalled();

    expect(withoutItem).toEqual(['HandEdited']);
    expect(items).toHaveLength(1);
  });

  it('shows an item with no active Mod ID, with what it offers', async () => {
    const ini = iniWith({ mods: [], items: ['1000000002'] });

    const item = await itemOf({ ini }, '1000000002');

    expect(item).toMatchObject({ modIds: [], availableModIds: ['ExampleLib'] });
  });

  it('gives a Mod ID offered by two items to the first one, and warns', async () => {
    const ini = iniWith({ mods: ['ExampleLib'], items: ['1000000002', '1000000006'] });

    const { items, warnings } = await setup({ ini }).listInstalled();

    expect(items[0]?.modIds).toEqual(['ExampleLib']);
    expect(items[1]).toMatchObject({ modIds: [], availableModIds: [] });
    expect(warnings).toEqual([
      { code: 'duplicated_mod_id', workshopId: '1000000006', modId: 'ExampleLib' },
    ]);
  });

  it('warns when the mod.info has an id other than the active one chosen when installing', async () => {
    const ini = iniWith({ mods: ['OldRenamedId'], items: ['1000000007'] });
    const installs = [install('1000000007', { modIds: ['OldRenamedId'] })];

    const item = await itemOf({ ini, installs }, '1000000007');
    const { warnings } = await setup({ ini, installs }).listInstalled();

    expect(item).toMatchObject({ modIds: ['OldRenamedId'], availableModIds: ['RenamedId'] });
    expect(warnings).toEqual([
      { code: 'mod_id_not_in_item', workshopId: '1000000007', modId: 'OldRenamedId' },
    ]);
  });

  it('lists the item when the Steam is down, with the name of the mod.info and no image', async () => {
    server.use(
      http.get(
        `${STEAM_API_URL}/IPublishedFileService/:method/v1/`,
        () => new HttpResponse(null, { status: 500 }),
      ),
    );
    const ini = iniWith({ mods: ['ExampleLib'], items: ['1000000002', '1000000003'] });

    const { items } = await setup({ ini }).listInstalled();

    expect(items.map((item) => [item.title, item.previewUrl])).toEqual([
      ['Example Library', null],
      ['Example Map', null],
    ]);
  });

  it('stops asking the Steam once it does not answer', async () => {
    server.use(
      http.get(
        `${STEAM_API_URL}/IPublishedFileService/:method/v1/`,
        () => new HttpResponse(null, { status: 500 }),
      ),
    );
    const items = Array.from(
      { length: 12 },
      (_, index) => `10000001${String(index).padStart(2, '0')}`,
    );

    await setup({ ini: iniWith({ items }) }).listInstalled();

    expect(calls.length).toBeLessThan(items.length);
  });

  it('lists the item with no key configured too', async () => {
    const ini = iniWith({ mods: ['ExampleLib'], items: ['1000000002'] });

    const item = await itemOf({ ini, apiKey: null }, '1000000002');

    expect(item.title).toBe('Example Library');
    expect(calls).toEqual([]);
  });

  it('keeps the title of the Workshop even when the item is not known there, using the name chosen', async () => {
    const ini = iniWith({ mods: ['RenamedId'], items: ['1000000007'] });

    expect((await itemOf({ ini }, '1000000007')).title).toBe('Example Renamed');
    expect(
      (
        await itemOf(
          { ini, installs: [install('1000000007', { modIds: ['RenamedId'] })] },
          '1000000007',
        )
      ).title,
    ).toBe('Chosen 1000000007');
  });

  it('treats a mod.info over the limit as missing instead of failing', async () => {
    const ini = iniWith({ mods: ['ChosenTooBig'], items: ['1000000008'] });
    const installs = [install('1000000008', { modIds: ['ChosenTooBig'] })];

    const item = await itemOf({ ini, installs }, '1000000008');

    expect(item).toMatchObject({ modIds: ['ChosenTooBig'], status: 'unchecked' });
  });

  it('marks an install that waits as pending, an item not in the file yet', async () => {
    const pending = [install('1000000003', { title: 'Example Map', modIds: ['ExampleMap'] })];

    const { items } = await setup({ pending }).listInstalled();

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      workshopId: '1000000003',
      pending: 'install',
      status: 'pending_download',
      modIds: ['ExampleMap'],
    });
  });

  it('keeps an item whose removal waits in the list, marked', async () => {
    const ini = iniWith({ mods: ['ExampleLib'], items: ['1000000002'] });
    const pending: ChangeIntent[] = [
      {
        type: 'mod.remove',
        workshopId: '1000000002',
        title: 'Example Library',
        modIds: ['ExampleLib'],
        maps: [],
      },
    ];

    expect((await itemOf({ ini, pending }, '1000000002')).pending).toBe('remove');
  });

  it('takes the situation from the port, but a download that did not happen stays pending', async () => {
    const seen: string[] = [];
    const loadResults: ModLoadResults = {
      statusOf: ({ workshopId, modIds }) => {
        seen.push(`${workshopId}:${modIds.join(',')}`);
        return 'loaded' satisfies ModStatus;
      },
    };
    const ini = iniWith({ mods: ['ExampleLib', 'FutureMod'], items: ['1000000002', '1000000011'] });
    const installs = [install('1000000011', { modIds: ['FutureMod'] })];

    const { items } = await setup({ ini, installs, loadResults }).listInstalled();

    expect(items.map((item) => item.status)).toEqual(['loaded', 'pending_download']);
    expect(seen).toEqual(['1000000002:ExampleLib']);
  });

  it.each([
    ['a file without the Mods= line', 'Password=x\nWorkshopItems=\nMap=\n'],
    ['a file with a line twice', 'Mods=\nMods=\nWorkshopItems=\nMap=\n'],
  ])('answers INSTALLED_MODS_UNAVAILABLE for %s, never an empty list', async (_name, ini) => {
    await expect(setup({ ini }).listInstalled()).rejects.toMatchObject({
      code: 'INSTALLED_MODS_UNAVAILABLE',
    });
  });

  it('answers INSTALLED_MODS_UNAVAILABLE when the file cannot be read, without its content', async () => {
    const ini = new AppError('INI_UNREADABLE', 'The serverIni could not be read');

    const error: unknown = await setup({ ini })
      .listInstalled()
      .catch((failure: unknown) => failure);

    expect(error).toMatchObject({
      code: 'INSTALLED_MODS_UNAVAILABLE',
      details: { reason: 'INI_UNREADABLE' },
    });
  });

  it('never lets another value of the district.ini out', async () => {
    const ini = iniWith({ mods: ['ExampleLib'], items: ['1000000002'] });

    const response = await setup({ ini }).listInstalled();

    expect(JSON.stringify(response)).not.toContain(SECRET);
    expect(JSON.stringify(response)).not.toContain('Synthetic');
  });
});

// The Steam says 1765000000 for the items 1000000001 to 1000000003 (steam/details-*.json).
const STEAM_UPDATED = 1_765_000_000;

function registryWith(dates: Record<string, number> | null): InstalledVersionSource {
  return {
    read: () =>
      Promise.resolve(
        dates === null
          ? null
          : new Map(Object.entries(dates).map(([id, seconds]) => [id, new Date(seconds * 1000)])),
      ),
  };
}

describe('listInstalled: update available', () => {
  const ini = iniWith({ items: ['1000000001', '1000000002', '1000000003'] });

  it('is true when the Steam has a version newer than the installed one, false when it is the same', async () => {
    const installedVersions = registryWith({
      '1000000001': STEAM_UPDATED,
      '1000000002': STEAM_UPDATED - 86_400,
      '1000000003': STEAM_UPDATED + 60,
    });

    const { items } = await setup({ ini, installedVersions }).listInstalled();

    expect(items.map((item) => [item.workshopId, item.updateAvailable])).toEqual([
      ['1000000001', false],
      ['1000000002', true],
      ['1000000003', false],
    ]);
  });

  it('goes back to false once the registry has the new date, as after a start that downloaded it', async () => {
    const dates: Record<string, number> = { '1000000002': STEAM_UPDATED - 86_400 };
    const installedVersions: InstalledVersionSource = {
      read: () => registryWith(dates).read(),
    };
    const service = setup({ ini, installedVersions });

    expect((await service.listInstalled()).items[1]?.updateAvailable).toBe(true);
    dates['1000000002'] = STEAM_UPDATED;

    expect((await service.listInstalled()).items[1]?.updateAvailable).toBe(false);
  });

  it('is null for every item when the registry cannot be read, and the list works as before', async () => {
    const { items } = await setup({
      ini,
      installedVersions: registryWith(null),
    }).listInstalled();

    expect(items.map((item) => item.updateAvailable)).toEqual([null, null, null]);
    expect(items.map((item) => item.title)).toEqual([
      'Example Vehicle Pack',
      'Example Library',
      'Example Map',
    ]);
  });

  it('is null when no registry is wired in', async () => {
    expect((await itemOf({ ini }, '1000000001')).updateAvailable).toBeNull();
  });

  it('is null for an item that has no entry in the registry', async () => {
    const installedVersions = registryWith({ '1000000001': STEAM_UPDATED - 1 });

    const { items } = await setup({ ini, installedVersions }).listInstalled();

    expect(items.map((item) => item.updateAvailable)).toEqual([true, null, null]);
  });

  it('is null when the Steam is down, and the list works', async () => {
    server.use(
      http.get(
        `${STEAM_API_URL}/IPublishedFileService/:method/v1/`,
        () => new HttpResponse(null, { status: 500 }),
      ),
    );
    const installedVersions = registryWith({ '1000000002': 1 });

    const { items } = await setup({ ini, installedVersions }).listInstalled();

    expect(items.map((item) => item.updateAvailable)).toEqual([null, null, null]);
  });

  it('is null for an install that waits, which has nothing downloaded to compare', async () => {
    const pendingIni = iniWith({ items: ['1000000001'] });
    const installedVersions = registryWith({ '1000000001': 1, '1000000002': 1 });

    const { items } = await setup({
      ini: pendingIni,
      installs: [install('1000000002')],
      pending: [install('1000000002')],
      installedVersions,
    }).listInstalled();

    expect(items.map((item) => [item.workshopId, item.updateAvailable])).toEqual([
      ['1000000001', true],
      ['1000000002', null],
    ]);
  });

  // Known limit (spike #281): an author who only edits the text of the page may move the date of the
  // Steam with nothing new to download. From the dates alone it looks like an update.
  it('cannot tell a new version from an edit of the text of the page: both show as an update', async () => {
    const installedVersions = registryWith({ '1000000001': STEAM_UPDATED - 1 });

    expect((await itemOf({ ini, installedVersions }, '1000000001')).updateAvailable).toBe(true);
  });

  it('reads the registry only for the list the page shows, never for the checks of an install', async () => {
    let reads = 0;
    const installedVersions: InstalledVersionSource = {
      read: () => {
        reads += 1;
        return Promise.resolve(null);
      },
    };

    await setup({ ini, installedVersions }).checkInstall('1000000001', 1);

    expect(reads).toBe(0);
  });
});
