import type { AddressInfo } from 'node:net';

import { ControllerHealthResponse } from '@dz/shared/controller';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildServer } from './http';

describe('controller http server', () => {
  const server = buildServer();
  let baseUrl = '';

  beforeEach(async () => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  });

  it('answers GET /health with 200 and the health payload', async () => {
    const response = await fetch(`${baseUrl}/health`);

    expect(response.status).toBe(200);
    expect(ControllerHealthResponse.safeParse(await response.json()).success).toBe(true);
  });

  it('answers 404 for an unknown route', async () => {
    const response = await fetch(`${baseUrl}/unknown`);

    expect(response.status).toBe(404);
  });
});
