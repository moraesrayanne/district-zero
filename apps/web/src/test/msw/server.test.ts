import { describe, expect, it } from 'vitest';

import { http, HttpResponse, modsState } from './index';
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

describe('MSW handlers of the mods', () => {
  const post = (body: unknown) =>
    fetch('/api/mods', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  it('answers a clean check and an applied install by default, and keeps the body', async () => {
    const check = await fetch('/api/mods/workshop/1000000013/install-check');
    const response = await post({ workshopId: '1000000013', modIds: ['ExampleLib'] });

    expect(await check.json()).toMatchObject({ outcome: 'apply_now', missingDependencies: [] });
    expect(await response.json()).toMatchObject({ result: 'applied' });
    expect(modsState.installBodies()).toEqual([
      { workshopId: '1000000013', modIds: ['ExampleLib'] },
    ]);
  });

  it('refuses the install with MISSING_DEPENDENCIES until the person confirms', async () => {
    modsState.setCheck({
      alreadyInstalled: false,
      missingDependencies: [{ workshopId: '1000000009', title: null }],
      outcome: 'pending',
      otherUsersPending: [],
    });

    const refused = await post({ workshopId: '1000000001', modIds: ['A'] });
    const accepted = await post({
      workshopId: '1000000001',
      modIds: ['A'],
      acknowledgeMissingDependencies: true,
    });

    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ code: 'MISSING_DEPENDENCIES' });
    expect(accepted.status).toBe(200);
  });
});
