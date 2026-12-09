import type { InstallCheckResponse, InstallModResponse } from '@dz/shared';
import { http, HttpResponse } from 'msw';

import { makeErrorResponse } from '../factories';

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

let check: InstallCheckResponse = CLEAN_CHECK;
let install: InstallModResponse = APPLIED;
let installBodies: unknown[] = [];
export const modsState = {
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
  },
};

export const modsHandlers = [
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
