import type { PendingChange, UndoPreviewResponse } from '@dz/shared';
import { http, HttpResponse } from 'msw';

import { makeErrorResponse } from '../factories';
import { BAD_PASSWORD_SUFFIX } from './auth';

// What undoing would do: nothing to undo at first. A test fills it with setUndo(); the calls of
// POST /api/changes/undo are kept to see that the password went in the body.
const NOTHING_TO_UNDO: UndoPreviewResponse = {
  available: false,
  keys: [],
  changes: [],
  pendingCount: 0,
};
let undoPreview: UndoPreviewResponse = NOTHING_TO_UNDO;
let undoBodies: unknown[] = [];
export const undoState = {
  set(next: UndoPreviewResponse) {
    undoPreview = next;
  },
  bodies: () => undoBodies,
  reset() {
    undoPreview = NOTHING_TO_UNDO;
    undoBodies = [];
  },
};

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
    undoState.reset();
  },
};

export const changesHandlers = [
  http.get('/api/changes/undo', () => HttpResponse.json(undoPreview)),

  // A password that ends with BAD_PASSWORD_SUFFIX is the wrong one, as in the other routes.
  http.post('/api/changes/undo', async ({ request }) => {
    const body = (await request.json()) as { password: string };
    undoBodies.push(body);
    if (body.password.endsWith(BAD_PASSWORD_SUFFIX)) {
      return HttpResponse.json(makeErrorResponse({ code: 'INVALID_PASSWORD' }), { status: 403 });
    }
    return HttpResponse.json({ operationId: 1 }, { status: 202 });
  }),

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
