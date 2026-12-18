import type {
  InstallCheckResponse,
  InstallModResponse,
  InstalledModsResponse,
  RemovalCheckResponse,
  RemoveModResponse,
  RequiredItem,
  WorkshopItemDetails,
} from '@dz/shared';
import { http, HttpResponse } from 'msw';

import { makeErrorResponse } from '../factories';
import { BAD_PASSWORD_SUFFIX } from './auth';

// What the window of installation sees: the check is worked out from the simulated Workshop and
// the installed list (what the item requires and is not installed is missing), with a server that
// is off, so the change is written at once. A test changes the check with setCheck() and the answer
// of the install with setInstall() (or an error with server.use()); the bodies the screen sent are
// kept to see the Mod IDs and the confirmation it chose.
const APPLIED: InstallModResponse = {
  result: 'applied',
  changeId: 1,
  warnings: [],
  missingDependencies: [],
};

// The installed mods of the simulated server, with names and IDs made up: one that loaded, one that
// did not, one waiting for the next start and one nobody checked.
export const INSTALLED_MODS: InstalledModsResponse = {
  items: [
    {
      workshopId: '1000000001',
      title: 'Example Library',
      previewUrl: null,
      modIds: ['ExampleLibrary'],
      availableModIds: ['ExampleLibrary'],
      maps: [],
      mapInUse: [],
      updateAvailable: false,
      requires: [],
      missingRequires: [],
      status: 'loaded',
      pending: null,
    },
    {
      workshopId: '1000000002',
      title: 'Example Vehicles',
      previewUrl: null,
      modIds: ['ExampleVehicles'],
      availableModIds: ['ExampleVehicles'],
      maps: [],
      mapInUse: [],
      updateAvailable: true,
      requires: ['ExampleLibrary'],
      missingRequires: [],
      status: 'not_loaded',
      pending: null,
    },
    {
      workshopId: '1000000003',
      title: 'Example Town',
      previewUrl: null,
      modIds: ['ExampleTown'],
      availableModIds: ['ExampleTown'],
      maps: ['example_town'],
      mapInUse: ['example_town'],
      updateAvailable: null,
      requires: [],
      missingRequires: [],
      status: 'pending_download',
      pending: 'install',
    },
    {
      workshopId: '1000000004',
      title: 'Example Radio',
      previewUrl: null,
      modIds: ['ExampleRadio'],
      availableModIds: ['ExampleRadio'],
      maps: [],
      mapInUse: [],
      updateAvailable: null,
      requires: [],
      missingRequires: [],
      status: 'unchecked',
      pending: null,
    },
  ],
  withoutItem: [],
  warnings: [],
};
// What removing finds: nothing in the way, a recent backup and a server that is off.
const FREE_REMOVAL = (workshopId: string, title: string): RemovalCheckResponse => ({
  workshopId,
  title,
  modIds: [],
  blocked: null,
  dependents: [],
  backup: { recent: true, lastSuccessAt: '2026-12-08T09:30:00.000Z' },
  outcome: 'apply_now',
});
const REMOVED: RemoveModResponse = {
  result: 'applied',
  changeId: 1,
  warnings: [],
  dependents: [],
};

// The simulated Workshop: the items of the Steam fixtures of the API (made-up names and IDs) that
// matter to the screen, then 30 more, so there is more than one page. IDs 1000000001 to 3 are the
// ones the installed list has.
const LIBRARY: RequiredItem = { workshopId: '1000000012', title: 'Example Base' };
function workshopItem(
  workshopId: string,
  title: string,
  extra: Partial<WorkshopItemDetails> = {},
): WorkshopItemDetails {
  return {
    workshopId,
    title,
    previewUrl: null,
    shortDescription: `Synthetic item ${title}.`,
    description: `[h1]${title}[/h1]\r\nSynthetic description of ${title}.`,
    subscriptions: 1000 + Number(workshopId.slice(-3)),
    updatedAt: '2026-11-01T12:00:00.000Z',
    tags: ['Build 42'],
    modIds: [title.replaceAll(' ', '')],
    mapFolders: [],
    requiredItems: [],
    appMatches: true,
    ...extra,
  };
}
export const WORKSHOP_ITEMS: readonly WorkshopItemDetails[] = [
  workshopItem('1000000001', 'Example Library', {
    description: [
      '[h1]Example Library[/h1]',
      'Shared code for the [b]examples[/b]. Not for [B42] only.',
      '[list]',
      '[*]First point',
      '[*]Second point, see [url=https://example.com/guide]the guide[/url]',
      '[/list]',
      'More at https://example.com/more.',
      '[img]https://example.com/banner.png[/img]',
      '[url=javascript:alert(1)]not a link[/url]',
      '<script>window.injected = true</script>',
      'Mod ID: ExampleLibrary',
    ].join('\r\n'),
  }),
  workshopItem('1000000002', 'Example Vehicles'),
  workshopItem('1000000003', 'Example Town', { mapFolders: ['example_town'] }),
  workshopItem('1000000011', 'Example Vehicle Pack', {
    modIds: ['ExampleVehiclePack', 'ExampleVehiclePackTrailers'],
    requiredItems: [LIBRARY],
  }),
  workshopItem('1000000012', 'Example Base'),
  workshopItem('1000000013', 'Example Boat', { modIds: [] }),
  workshopItem('1000000014', 'Example Map Pack', { mapFolders: ['example_map_pack'] }),
  ...Array.from({ length: 30 }, (_, index) =>
    workshopItem(
      String(1000000101 + index),
      `Example Filler ${String(index + 1).padStart(2, '0')}`,
    ),
  ),
];
// As the fixtures: a collection and an item of another game are refused with their reason.
const NOT_FOUND_REASONS: Record<string, 'collection' | 'other_app'> = {
  '1000000020': 'collection',
  '1000000021': 'other_app',
};

let checkChanges: Partial<InstallCheckResponse> = {};
let searches: Record<string, string>[] = [];
let install: InstallModResponse = APPLIED;
let installBodies: unknown[] = [];
let installed: InstalledModsResponse = INSTALLED_MODS;
let removalCheck: Partial<RemovalCheckResponse> = {};
let removal: RemoveModResponse = REMOVED;
let removeBodies: unknown[] = [];
export const modsState = {
  setInstalled(next: InstalledModsResponse) {
    installed = next;
  },
  // Fields of the check that differ from the free one (a block, a dependent, no recent backup).
  setRemovalCheck(next: Partial<RemovalCheckResponse>) {
    removalCheck = next;
  },
  setRemoval(next: RemoveModResponse) {
    removal = next;
  },
  removeBodies: () => removeBodies,
  // Fields of the check that differ from the one worked out (already installed, server on, ...).
  setCheck(next: Partial<InstallCheckResponse>) {
    checkChanges = next;
  },
  // The queries the Workshop search received, as the address carried them.
  searches: () => searches,
  setInstall(next: InstallModResponse) {
    install = next;
  },
  installBodies: () => installBodies,
  reset() {
    checkChanges = {};
    searches = [];
    install = APPLIED;
    installBodies = [];
    installed = INSTALLED_MODS;
    removalCheck = {};
    removal = REMOVED;
    removeBodies = [];
  },
};

function checkOf(workshopId: string): InstallCheckResponse {
  const required = WORKSHOP_ITEMS.find((item) => item.workshopId === workshopId)?.requiredItems;
  const has = (id: string) => installed.items.some((mod) => mod.workshopId === id);
  return {
    alreadyInstalled: has(workshopId),
    missingDependencies: (required ?? []).filter((entry) => !has(entry.workshopId)),
    outcome: 'apply_now',
    otherUsersPending: [],
    ...checkChanges,
  };
}

function notFound(workshopId: string) {
  const reason = NOT_FOUND_REASONS[workshopId] ?? 'unavailable';
  return HttpResponse.json(
    makeErrorResponse({ code: 'WORKSHOP_ITEM_NOT_FOUND', details: { reason } }),
    { status: 404 },
  );
}

export const modsHandlers = [
  http.get('/api/mods/workshop', ({ request }) => {
    const params = new URL(request.url).searchParams;
    searches.push(Object.fromEntries(params));
    const text = (params.get('q') ?? '').toLowerCase();
    const page = Number(params.get('page') ?? 1);
    const perPage = Number(params.get('perPage') ?? 20);
    const found = WORKSHOP_ITEMS.filter((item) => item.title.toLowerCase().includes(text));
    return HttpResponse.json({
      // The list carries the summary of each item, not its details.
      items: found.slice((page - 1) * perPage, page * perPage).map((item) => ({
        workshopId: item.workshopId,
        title: item.title,
        previewUrl: item.previewUrl,
        shortDescription: item.shortDescription,
        subscriptions: item.subscriptions,
        updatedAt: item.updatedAt,
        tags: item.tags,
      })),
      total: found.length,
      page,
      perPage,
    });
  }),

  http.get('/api/mods/workshop/:workshopId', ({ params }) => {
    const item = WORKSHOP_ITEMS.find((candidate) => candidate.workshopId === params.workshopId);
    return item ? HttpResponse.json(item) : notFound(String(params.workshopId));
  }),

  http.get('/api/mods', () => HttpResponse.json(installed)),

  http.get('/api/mods/:workshopId/removal-check', ({ params }) => {
    const workshopId = String(params.workshopId);
    const mod = installed.items.find((item) => item.workshopId === workshopId);
    if (!mod) {
      return HttpResponse.json(makeErrorResponse({ code: 'MOD_NOT_INSTALLED' }), { status: 404 });
    }
    return HttpResponse.json({
      ...FREE_REMOVAL(workshopId, mod.title),
      modIds: mod.modIds,
      ...removalCheck,
    });
  }),

  // The password and the acknowledgement go in the body; a wrong one (BAD_PASSWORD_SUFFIX) is
  // refused as in the other routes, and a right one takes the mod off the simulated list.
  http.post('/api/mods/:workshopId/remove', async ({ request, params }) => {
    const body = (await request.json()) as { password: string };
    removeBodies.push(body);
    if (body.password.endsWith(BAD_PASSWORD_SUFFIX)) {
      return HttpResponse.json(makeErrorResponse({ code: 'INVALID_PASSWORD' }), { status: 403 });
    }
    const workshopId = String(params.workshopId);
    installed = { ...installed, items: installed.items.filter((i) => i.workshopId !== workshopId) };
    return HttpResponse.json(removal);
  }),

  http.get('/api/mods/workshop/:workshopId/install-check', ({ params }) =>
    HttpResponse.json(checkOf(String(params.workshopId))),
  ),

  http.post('/api/mods', async ({ request }) => {
    const body = (await request.json()) as {
      workshopId: string;
      modIds: string[];
      acknowledgeMissingDependencies?: boolean;
    };
    installBodies.push(body);
    const check = checkOf(body.workshopId);
    // As the API: required items missing and not confirmed stop the install.
    if (check.missingDependencies.length > 0 && body.acknowledgeMissingDependencies !== true) {
      return HttpResponse.json(
        makeErrorResponse({
          code: 'MISSING_DEPENDENCIES',
          details: { items: check.missingDependencies },
        }),
        { status: 409 },
      );
    }
    if (check.alreadyInstalled) {
      return HttpResponse.json(
        makeErrorResponse({
          code: 'MOD_ALREADY_INSTALLED',
          details: { pendingRemoval: false, pendingInstall: false },
        }),
        { status: 409 },
      );
    }
    const item = WORKSHOP_ITEMS.find((candidate) => candidate.workshopId === body.workshopId);
    installed = {
      ...installed,
      items: [
        ...installed.items,
        {
          workshopId: body.workshopId,
          title: item?.title ?? body.workshopId,
          previewUrl: null,
          modIds: body.modIds,
          availableModIds: body.modIds,
          maps: [],
          mapInUse: [],
          updateAvailable: null,
          requires: [],
          missingRequires: [],
          status: 'pending_download',
          pending: install.result === 'pending' ? 'install' : null,
        },
      ],
    };
    return HttpResponse.json({ ...install, missingDependencies: check.missingDependencies });
  }),
];
