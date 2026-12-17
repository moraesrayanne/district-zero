import type { AutoShutdownBody, AutoShutdownState } from '@dz/shared';
import { http, HttpResponse } from 'msw';

import { makeAutoShutdownState, makeErrorResponse } from '../factories';

// The automatic shutdown of the simulated API: on, 30 minutes, server off. A test sets the state
// with set() and reads what the card sent from puts().
let state: AutoShutdownState = makeAutoShutdownState();
let puts: AutoShutdownBody[] = [];
let failure: { status: number; code: 'AUTO_SHUTDOWN_INVALID' | 'INTERNAL_ERROR' } | null = null;

export const autoShutdownState = {
  state: () => state,
  puts: () => puts,
  set(next: AutoShutdownState) {
    state = next;
  },
  // The next PUTs fail with this status and code.
  failPuts(status: number, code: 'AUTO_SHUTDOWN_INVALID' | 'INTERNAL_ERROR') {
    failure = { status, code };
  },
  reset() {
    state = makeAutoShutdownState();
    puts = [];
    failure = null;
  },
};

export const autoShutdownHandlers = [
  http.get('/api/auto-shutdown', () => HttpResponse.json(state)),

  http.put('/api/auto-shutdown', async ({ request }) => {
    const body = (await request.json()) as AutoShutdownBody;
    puts.push(body);
    if (failure) {
      return HttpResponse.json(makeErrorResponse({ code: failure.code }), {
        status: failure.status,
      });
    }
    state = {
      ...state,
      settings: { ...state.settings, ...body },
      serverNow: new Date().toISOString(),
    };
    return HttpResponse.json(state);
  }),
];
