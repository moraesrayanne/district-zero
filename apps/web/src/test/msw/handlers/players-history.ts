import { http, HttpResponse } from 'msw';

import { makePlayerHistoryPage } from '../factories';

// Nobody came yet: the history shows its empty state. A test about the visits sets its own pages
// with server.use().
export const playersHistoryHandlers = [
  http.get('/api/players/history', () => HttpResponse.json(makePlayerHistoryPage())),
];
