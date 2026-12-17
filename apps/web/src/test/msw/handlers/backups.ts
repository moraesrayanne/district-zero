import type { BackupsResponse } from '@dz/shared';
import { http, HttpResponse } from 'msw';

// The list of the backups of the simulated API: empty at first. A test fills it with set().
const EMPTY: BackupsResponse = {
  runs: [],
  serverNow: '2026-12-10T15:00:00.000Z',
  historyAvailable: true,
  request: null,
  nextRequestAt: null,
};
let response: BackupsResponse = EMPTY;

export const backupsState = {
  set(next: BackupsResponse) {
    response = next;
  },
  reset() {
    response = EMPTY;
  },
};

export const backupsHandlers = [http.get('/api/backups', () => HttpResponse.json(response))];
