import { http, HttpResponse } from 'msw';

import {
  makePlayers,
  makePowerOperationResponse,
  makeServerState,
  makeStartFailureResponse,
} from '../factories';

// The server of the Painel: off, with nobody online. A test changes it with server.use().
export const serverHandlers = [
  http.get('/api/server', () => HttpResponse.json(makeServerState())),
  http.get('/api/players', () => HttpResponse.json(makePlayers())),
  http.get('/api/server/start-failure', () => HttpResponse.json(makeStartFailureResponse())),
  http.post('/api/server/start', () =>
    HttpResponse.json(makePowerOperationResponse(), { status: 202 }),
  ),
  http.post('/api/server/stop', () =>
    HttpResponse.json(makePowerOperationResponse({}), { status: 202 }),
  ),
  http.post('/api/server/restart', () =>
    HttpResponse.json(makePowerOperationResponse({}), { status: 202 }),
  ),
];
