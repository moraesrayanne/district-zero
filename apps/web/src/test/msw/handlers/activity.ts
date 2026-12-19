import { http, HttpResponse } from 'msw';

import { makeActivityPage } from '../factories';

// Nothing recorded yet: the Atividade shows its empty state. A test that is about the timeline
// sets its own pages with server.use().
export const activityHandlers = [
  http.get('/api/activity', () => HttpResponse.json(makeActivityPage())),
];
