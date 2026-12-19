import {
  type Author,
  type ChangeIntent,
  type ModInstallIntent,
  type PendingChange,
  type SubmitResult,
} from '@dz/shared';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { FAKE_STEAM_KEY, useSteamServer } from '../../../test/msw/steam';
import { WORKSHOP_FIXTURES } from '../../../test/workshop';
import { AppError } from '../../core/errors/app-error';
import { createFakeClock } from '../../platform/clock';
import { createSteamWorkshop, STEAM_API_URL } from '../../platform/steam/workshop';
import { createWorkshopFiles } from '../../platform/workshop-files';
import { createModsService, type ParsedInstallRequest } from './service';
import { noInstalledSources } from './test-support';

const { server, calls } = useSteamServer();

const ANA = { kind: 'user', id: 1, name: 'Ana' } as const;
const BIA = { kind: 'user', id: 2, name: 'Bia' } as const;
const PREFIX = String.fromCharCode(92);

function iniWith(mods: string[], items: string[]) {
  return [
    'Password=SYNTHETIC-PASSWORD-1234',
    `Mods=${mods.map((id) => PREFIX + id).join(';')}`,
    `WorkshopItems=${items.join(';')}`,
    'Map=Muldraugh, KY',
    '',
  ].join('\n');
}

const request = (workshopId: string, extra: Partial<ParsedInstallRequest> = {}) => ({
  workshopId,
  modIds: ['ExampleLib'],
  mapFolders: [],
  acknowledgeMissingDependencies: false,
  ...extra,
});

interface World {
  ini?: string;
  pending?: PendingChange[];
  off?: boolean;
  submit?: (intent: ChangeIntent) => Promise<SubmitResult>;
}

function setup({ ini = iniWith([], []), pending = [], off = true, submit }: World = {}) {
  const submitted = vi.fn(
    submit ??
      ((): Promise<SubmitResult> =>
        Promise.resolve({
          result: off ? 'applied' : 'pending',
          changeId: 7,
          warnings: [],
        })),
  );
  const mods = createModsService({
    steam: createSteamWorkshop({ apiKey: FAKE_STEAM_KEY }),
    clock: createFakeClock(),
    backup: noInstalledSources.backup,
    activity: noInstalledSources.activity,
    ini: { read: () => Promise.resolve(ini) },
    workshopFiles: createWorkshopFiles({
      dir: WORKSHOP_FIXTURES,
      logger: { warn: () => undefined },
    }),
    changes: {
      pending: () => Promise.resolve(pending),
      installsOf: () => Promise.resolve(new Map()),
      submit: (intent, actor, ip, options) => {
        void actor;
        void ip;
        void options;
        return submitted(intent);
      },
      serverIsOff: () => off,
    },
  });
  return { mods, submitted };
}

const pendingOf = (intent: ChangeIntent, author: Author = BIA): PendingChange => ({
  id: 1,
  intent,
  author,
  createdAt: '2026-12-09T12:00:00.000Z',
});
const installIntent = (workshopId: string, modIds: string[]): ModInstallIntent => ({
  type: 'mod.install',
  workshopId,
  title: 'Waiting',
  modIds,
  maps: [],
  requires: [],
});

const failureOf = async (work: Promise<unknown>) =>
  work.then(
    () => {
      throw new Error('Expected a failure');
    },
    (error: unknown) => error as AppError,
  );

describe('installMod', () => {
  it('hands the intent to the changes with the title, the Mod IDs, the maps and nothing required', async () => {
    const { mods, submitted } = setup();

    const result = await mods.installMod({
      actor: ANA,
      request: request('1000000003', { modIds: ['ExampleMap'], mapFolders: ['example_map'] }),
    });

    expect(result).toEqual({
      result: 'applied',
      changeId: 7,
      warnings: [],
      missingDependencies: [],
    });
    expect(submitted).toHaveBeenCalledWith({
      type: 'mod.install',
      workshopId: '1000000003',
      title: 'Example Map',
      modIds: ['ExampleMap'],
      maps: ['example_map'],
      requires: [],
    });
  });

  it('answers pending when the server is on, whatever the changes say', async () => {
    const { mods } = setup({ off: false });

    expect((await mods.installMod({ actor: ANA, request: request('1000000002') })).result).toBe(
      'pending',
    );
  });

  it('refuses an item that needs another that is not installed, listing it', async () => {
    const { mods, submitted } = setup();

    const error = await failureOf(mods.installMod({ actor: ANA, request: request('1000000001') }));

    expect(error).toMatchObject({
      code: 'MISSING_DEPENDENCIES',
      details: {
        items: [
          { workshopId: '1000000002', title: 'Example Library' },
          { workshopId: '1000000009', title: null },
        ],
      },
    });
    expect(submitted).not.toHaveBeenCalled();
  });

  it('goes on with the confirmation, taking the Mod IDs of the required item from its page', async () => {
    const { mods, submitted } = setup();

    const result = await mods.installMod({
      actor: ANA,
      request: request('1000000001', {
        modIds: ['ExampleVehicles'],
        acknowledgeMissingDependencies: true,
      }),
    });

    expect(result.missingDependencies.map((item) => item.workshopId)).toEqual([
      '1000000002',
      '1000000009',
    ]);
    expect(submitted).toHaveBeenCalledWith(
      expect.objectContaining({ requires: ['examplelib'] }) as ModInstallIntent,
    );
  });

  it('takes the Mod IDs of an installed required item from the list', async () => {
    const { mods, submitted } = setup({ ini: iniWith(['ExampleLib'], ['1000000002']) });

    const result = await mods.installMod({
      actor: ANA,
      request: request('1000000001', {
        modIds: ['ExampleVehicles'],
        acknowledgeMissingDependencies: true,
      }),
    });

    expect(result.missingDependencies.map((item) => item.workshopId)).toEqual(['1000000009']);
    expect(submitted).toHaveBeenCalledWith(
      expect.objectContaining({ requires: ['ExampleLib'] }) as ModInstallIntent,
    );
  });

  it('does not count as missing an item another change is installing', async () => {
    const pending = [
      pendingOf(installIntent('1000000002', ['ExampleLib'])),
      pendingOf(installIntent('1000000009', ['Gone'])),
    ];
    const { mods, submitted } = setup({ pending });

    const result = await mods.installMod({
      actor: ANA,
      request: request('1000000001', { modIds: ['ExampleVehicles'] }),
    });

    expect(result.missingDependencies).toEqual([]);
    expect(submitted).toHaveBeenCalledWith(
      expect.objectContaining({ requires: ['ExampleLib', 'Gone'] }) as ModInstallIntent,
    );
  });

  it('refuses an item that is in the file', async () => {
    const { mods, submitted } = setup({ ini: iniWith(['ExampleLib'], ['1000000002']) });

    const error = await failureOf(mods.installMod({ actor: ANA, request: request('1000000002') }));

    expect(error).toMatchObject({
      code: 'MOD_ALREADY_INSTALLED',
      details: { pendingRemoval: false, pendingInstall: false },
    });
    expect(submitted).not.toHaveBeenCalled();
  });

  it('refuses an item with an install that waits, from anyone', async () => {
    const { mods } = setup({ pending: [pendingOf(installIntent('1000000002', ['ExampleLib']))] });

    const error = await failureOf(mods.installMod({ actor: ANA, request: request('1000000002') }));

    expect(error).toMatchObject({
      code: 'MOD_ALREADY_INSTALLED',
      details: { pendingInstall: true },
    });
  });

  it('says a removal waits when the item is in the file with one pending', async () => {
    const removal: ChangeIntent = {
      type: 'mod.remove',
      workshopId: '1000000002',
      title: 'Example Library',
      modIds: ['ExampleLib'],
      maps: [],
    };
    const { mods } = setup({
      ini: iniWith(['ExampleLib'], ['1000000002']),
      pending: [pendingOf(removal)],
    });

    const error = await failureOf(mods.installMod({ actor: ANA, request: request('1000000002') }));

    expect(error).toMatchObject({
      code: 'MOD_ALREADY_INSTALLED',
      details: { pendingRemoval: true, pendingInstall: false },
    });
  });

  it.each([
    ['1000000004', 'WORKSHOP_ITEM_NOT_FOUND'],
    ['1000000099', 'WORKSHOP_ITEM_NOT_FOUND'],
  ])('does not go on for %s: %s', async (id, code) => {
    const { mods, submitted } = setup();

    expect(await failureOf(mods.installMod({ actor: ANA, request: request(id) }))).toMatchObject({
      code,
    });
    expect(submitted).not.toHaveBeenCalled();
  });

  it('does not go on when the Steam is down, since the requirements cannot be checked', async () => {
    server.use(
      http.get(
        `${STEAM_API_URL}/IPublishedFileService/:method/v1/`,
        () => new HttpResponse(null, { status: 500 }),
      ),
    );
    const { mods, submitted } = setup();

    const error = await failureOf(mods.installMod({ actor: ANA, request: request('1000000002') }));

    expect(error).toMatchObject({ code: 'STEAM_UNAVAILABLE' });
    expect(submitted).not.toHaveBeenCalled();
  });

  it('passes on what the changes refuse, and the replace option, as they are', async () => {
    const conflict = new AppError('CHANGE_CONFLICT', 'Someone else has a change on it');
    const { mods, submitted } = setup({ submit: () => Promise.reject(conflict) });

    expect(
      await failureOf(
        mods.installMod({ actor: ANA, request: request('1000000002', { replace: true }) }),
      ),
    ).toBe(conflict);
    expect(submitted).toHaveBeenCalledOnce();
  });

  it('keeps the title inside the limit of the intent', async () => {
    server.use(
      http.get(`${STEAM_API_URL}/IPublishedFileService/:method/v1/`, () =>
        HttpResponse.json({
          response: {
            publishedfiledetails: [
              {
                publishedfileid: '1000000020',
                result: 1,
                title: 'T'.repeat(300),
                consumer_appid: 108600,
                file_type: 0,
                visibility: 0,
              },
            ],
          },
        }),
      ),
    );
    const { mods, submitted } = setup();

    await mods.installMod({ actor: ANA, request: request('1000000020') });

    expect((submitted.mock.calls[0]?.[0] as ModInstallIntent).title).toHaveLength(200);
  });
});

describe('checkInstall', () => {
  it('says what would happen and creates nothing', async () => {
    const { mods, submitted } = setup({ off: false });

    const check = await mods.checkInstall('1000000001', ANA.id);

    expect(check).toMatchObject({
      alreadyInstalled: false,
      outcome: 'pending',
      otherUsersPending: [],
    });
    expect(check.missingDependencies).toHaveLength(2);
    expect(submitted).not.toHaveBeenCalled();
  });

  it('says apply_now with the server off and lists the other people with changes waiting, once each', async () => {
    const pending = [
      pendingOf(installIntent('1', ['a']), BIA),
      pendingOf(installIntent('2', ['b']), BIA),
      pendingOf(installIntent('3', ['c']), ANA),
    ];
    const { mods } = setup({ pending });

    const check = await mods.checkInstall('1000000002', ANA.id);

    expect(check.outcome).toBe('apply_now');
    expect(check.otherUsersPending).toEqual([BIA]);
  });

  it('says it is already installed instead of failing', async () => {
    const { mods } = setup({ ini: iniWith(['ExampleLib'], ['1000000002']) });

    expect((await mods.checkInstall('1000000002', ANA.id)).alreadyInstalled).toBe(true);
  });

  it('asks the Steam for the item once and keeps it for the install that follows', async () => {
    const { mods } = setup();

    await mods.checkInstall('1000000002', ANA.id);
    await mods.installMod({ actor: ANA, request: request('1000000002') });

    expect(calls).toHaveLength(1);
  });
});
