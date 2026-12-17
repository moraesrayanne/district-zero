import { AutoShutdownBody, AutoShutdownResponse } from '@dz/shared';

import { apiRequest } from '@/shared/api/client';

// The automatic shutdown: the settings, the situation of the countdown and the server clock.
export const autoShutdownApi = {
  get: (signal?: AbortSignal) =>
    apiRequest({
      method: 'GET',
      path: '/api/auto-shutdown',
      response: AutoShutdownResponse,
      signal,
    }),

  update: (body: AutoShutdownBody) =>
    apiRequest({
      method: 'PUT',
      path: '/api/auto-shutdown',
      request: AutoShutdownBody,
      body,
      response: AutoShutdownResponse,
    }),
};
