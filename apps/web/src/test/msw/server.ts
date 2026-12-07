import { setupServer } from 'msw/node';

import { defaultHandlers } from './handlers';

export const server = setupServer(...defaultHandlers);

const unhandledRequests: string[] = [];

// The "error" strategy makes the request fail. It is also recorded because the code under test may
// swallow that failure: the test then fails in afterEach.
export function startServer() {
  server.events.on('request:unhandled', ({ request }) => {
    unhandledRequests.push(`${request.method} ${request.url}`);
  });
  server.listen({ onUnhandledFrame: 'error' });
}

export function assertNoUnhandledRequests() {
  const requests = unhandledRequests.splice(0);
  if (requests.length === 0) return;
  throw new Error(
    `Requests without an MSW handler (add one with server.use()):\n${requests.join('\n')}`,
  );
}
