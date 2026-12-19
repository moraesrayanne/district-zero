import { http } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { createRecordedFetch } from '../../src/platform/steam/recorded';
import { STEAM_API_URL } from '../../src/platform/steam/workshop';

// Clearly not a key: the tests look for it in what the API says.
export const FAKE_STEAM_KEY = 'KEY-FALSA-0000000000000000';

// The Steam of the tests: the recorded files answer, and any call that no handler knows fails the
// test, so nothing here ever reaches the network. `calls` holds the address of each call the
// adapter made (emptied after each test), to check the parameters it sent.
export function useSteamServer() {
  const calls: URL[] = [];
  const recorded = createRecordedFetch();
  const server = setupServer(
    http.get(`${STEAM_API_URL}/IPublishedFileService/:method/v1/`, ({ request }) => {
      calls.push(new URL(request.url));
      return recorded(request.url);
    }),
  );

  beforeAll(() => {
    server.listen({ onUnhandledFrame: 'error' });
  });
  afterEach(() => {
    server.resetHandlers();
    calls.length = 0;
  });
  afterAll(() => {
    server.close();
  });

  return { server, calls };
}
