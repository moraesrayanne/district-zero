import { describe, expect, it } from 'vitest';

import { http, HttpResponse } from './index';
import { assertNoUnhandledRequests, server } from './server';

describe('MSW server', () => {
  it('answers the default handler', async () => {
    const response = await fetch('/api/health');

    expect(await response.json()).toEqual({ status: 'ok' });
  });

  it('lets a test replace a handler with server.use', async () => {
    server.use(http.get('/api/health', () => new HttpResponse(null, { status: 502 })));

    expect((await fetch('/api/health')).status).toBe(502);
  });

  it('fails the test for a request without a handler', async () => {
    await expect(fetch('/api/without-handler')).rejects.toThrow();

    expect(() => assertNoUnhandledRequests()).toThrow(
      /Requests without an MSW handler[\s\S]*GET .*\/api\/without-handler/,
    );
    // The list is emptied, so the afterEach of setup.ts does not fail this test too.
    expect(() => assertNoUnhandledRequests()).not.toThrow();
  });
});
