import type { PendingChange } from '@dz/shared';
import { http, HttpResponse } from 'msw';

import { makeErrorResponse } from '../factories';

// The pending changes of the simulated server: none at first. A test fills them with set();
// reset() empties them before the next test.
let pending: PendingChange[] = [];
export const changesState = {
  pending: () => pending,
  set(next: PendingChange[]) {
    pending = next;
  },
  reset() {
    pending = [];
  },
};

export const changesHandlers = [
  http.get('/api/changes', () => HttpResponse.json({ pending })),

  http.delete('/api/changes/:id', ({ params }) => {
    const id = Number(params.id);
    if (!pending.some((change) => change.id === id)) {
      return HttpResponse.json(makeErrorResponse({ code: 'CHANGE_NOT_PENDING' }), { status: 409 });
    }
    pending = pending.filter((change) => change.id !== id);
    return new HttpResponse(null, { status: 204 });
  }),

  http.post('/api/changes/discard-all', () => {
    const discarded = pending.length;
    pending = [];
    return HttpResponse.json({ discarded });
  }),
];
