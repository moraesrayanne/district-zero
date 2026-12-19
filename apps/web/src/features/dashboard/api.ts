import {
  PlayersResponse,
  PowerOperationResponse,
  RestartServerBody,
  ServerState,
  StartFailureResponse,
  StartServerBody,
  StopServerBody,
} from '@dz/shared';

import { apiRequest } from '@/shared/api/client';

// The routes of the server and of the power buttons (E5-04, E5-07, E5-08, E6-01).
export const serverApi = {
  state: (signal?: AbortSignal) =>
    apiRequest({ method: 'GET', path: '/api/server', response: ServerState, signal }),

  players: (signal?: AbortSignal) =>
    apiRequest({ method: 'GET', path: '/api/players', response: PlayersResponse, signal }),

  startFailure: (signal?: AbortSignal) =>
    apiRequest({
      method: 'GET',
      path: '/api/server/start-failure',
      response: StartFailureResponse,
      signal,
    }),

  start: () =>
    apiRequest({
      method: 'POST',
      path: '/api/server/start',
      request: StartServerBody,
      body: {},
      response: PowerOperationResponse,
    }),

  stop: (confirmPlayersOnline: boolean) =>
    apiRequest({
      method: 'POST',
      path: '/api/server/stop',
      request: StopServerBody,
      body: { confirmPlayersOnline },
      response: PowerOperationResponse,
    }),

  restart: (confirmPlayersOnline: boolean) =>
    apiRequest({
      method: 'POST',
      path: '/api/server/restart',
      request: RestartServerBody,
      body: { confirmPlayersOnline },
      response: PowerOperationResponse,
    }),
};
