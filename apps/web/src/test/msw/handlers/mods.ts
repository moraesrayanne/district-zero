import type {
  InstallCheckResponse,
  InstallModResponse,
  InstalledModsResponse,
  RemovalCheckResponse,
  RemoveModResponse,
} from '@dz/shared';
import { http, HttpResponse } from 'msw';

import { makeErrorResponse } from '../factories';
import { BAD_PASSWORD_SUFFIX } from './auth';

// What the window of installation sees: nothing to warn about and a server that is off, so the
// change is written at once. A test sets the check with setCheck() and the answer of the install
// with setInstall() (or an error with server.use()); the bodies the screen sent are kept to see the
// Mod IDs and the confirmation it chose.
const CLEAN_CHECK: InstallCheckResponse = {
  alreadyInstalled: false,
  missingDependencies: [],
  outcome: 'apply_now',
  otherUsersPending: [],
};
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

let check: InstallCheckResponse = CLEAN_CHECK;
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
  setCheck(next: InstallCheckResponse) {
    check = next;
  },
  setInstall(next: InstallModResponse) {
    install = next;
  },
  installBodies: () => installBodies,
  reset() {
    check = CLEAN_CHECK;
    install = APPLIED;
    installBodies = [];
    installed = INSTALLED_MODS;
    removalCheck = {};
    removal = REMOVED;
    removeBodies = [];
  },
};

export const modsHandlers = [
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

  http.get('/api/mods/workshop/:workshopId/install-check', () => HttpResponse.json(check)),

  http.post('/api/mods', async ({ request }) => {
    const body = (await request.json()) as { acknowledgeMissingDependencies?: boolean };
    installBodies.push(body);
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
    return HttpResponse.json({ ...install, missingDependencies: check.missingDependencies });
  }),
];
