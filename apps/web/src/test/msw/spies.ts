import { http, HttpResponse } from 'msw';
import { vi } from 'vitest';

import { authState } from './handlers/auth';
import { server } from './server';

// Counts the sign-outs the app sends, and still ends the simulated session.
export function spyOnLogout() {
  const calls = vi.fn();
  server.use(
    http.post('/api/auth/logout', () => {
      calls();
      authState.signedOut();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return calls;
}
