import { http, HttpResponse } from 'msw';

import { makeHealthResponse } from '../factories';

export const healthHandlers = [
  http.get('/api/health', () => HttpResponse.json(makeHealthResponse())),
];
