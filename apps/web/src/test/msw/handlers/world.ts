import type { WorldChangesBody, WorldChangesResponse, WorldResponse } from '@dz/shared';
import { http, HttpResponse } from 'msw';

import { worldFixture } from '@/features/world/test/fixture';

// The options of the simulated server: the small sample of the Mundo tests. A test replaces them
// with set(); the bodies of the saves are kept to see what the screen sent.
let response: WorldResponse = worldFixture();
let saved: WorldChangesBody[] = [];
// `pending`: the server is on and the change waits; `applied`: it was off and the file was written.
let result: WorldChangesResponse['result'] = 'pending';
export const worldState = {
  set(next: WorldResponse) {
    response = next;
  },
  saved: () => saved,
  setResult(next: WorldChangesResponse['result']) {
    result = next;
  },
  reset() {
    response = worldFixture();
    saved = [];
    result = 'pending';
  },
};

export const worldHandlers = [
  http.get('/api/world', () =>
    HttpResponse.json(response, { headers: { 'Cache-Control': 'no-store' } }),
  ),
  http.post('/api/world/changes', async ({ request }) => {
    saved.push((await request.json()) as WorldChangesBody);
    return HttpResponse.json({ result, changeIds: [1], derived: [], warnings: [] });
  }),
];
