import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { type AddressInfo } from 'node:net';
import path from 'node:path';
import { ErrorResponse, HealthResponse } from '@dz/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../platform/config';
import { DATABASE_FILE } from '../platform/db';
import { createApp } from './composition-root';

const SECRET = 'segredo-de-teste-com-mais-de-trinta-e-dois-caracteres';

let dataDir: string;

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'dz-app-test-'));
});

afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

function configOf(env: Record<string, string> = {}) {
  const result = loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DZ_DATA_DIR: dataDir,
    ...env,
  });
  if (!result.ok) throw new Error(result.problems.join('; '));
  return result.config;
}

const realEnv = {
  DZ_CONTROLLER_MODE: 'real',
  DZ_CONTROLLER_URL: 'http://127.0.0.1:1',
  DZ_CONTROLLER_SECRET: SECRET,
};

describe('createApp', () => {
  it('builds the app from the configuration alone', async () => {
    const app = await createApp(configOf());

    const health = await app.inject({ method: 'GET', url: '/api/health' });
    const missing = await app.inject({ method: 'GET', url: '/api/nope' });

    expect(HealthResponse.safeParse(health.json()).success).toBe(true);
    expect(ErrorResponse.parse(missing.json()).code).toBe('NOT_FOUND');
    await app.close();
  });

  it('creates the database in the data folder and closes it with the app', async () => {
    const app = await createApp(configOf());
    const file = path.join(dataDir, DATABASE_FILE);

    expect(existsSync(file)).toBe(true);
    // The -wal file disappears only when the last connection closes.
    expect(existsSync(`${file}-wal`)).toBe(true);

    await app.close();

    expect(existsSync(`${file}-wal`)).toBe(false);
  });

  it('does not build the app when the database cannot be opened', async () => {
    await expect(
      createApp(configOf({ DZ_DATA_DIR: path.join(dataDir, 'x', '\0') })),
    ).rejects.toThrow(/pasta de dados|abrir o banco/);
  });

  it('serves the event stream', async () => {
    const app = await createApp(configOf());
    await app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = app.server.address() as AddressInfo;

    const response = await fetch(`http://127.0.0.1:${port}/api/events`);

    expect(response.headers.get('content-type')).toBe('text/event-stream; charset=utf-8');
    await response.body?.cancel();
    await app.close();
  });

  it('serves the simulator route in simulated mode', async () => {
    const app = await createApp(configOf({ DZ_CONTROLLER_MODE: 'simulated' }));

    const response = await app.inject({
      method: 'PUT',
      url: '/api/dev/simulator',
      payload: { scenario: 'hang', reset: true },
    });

    expect(response.statusCode).toBe(204);
    await app.close();
  });

  it('has no simulator route in real mode', async () => {
    const app = await createApp(configOf(realEnv));

    const response = await app.inject({
      method: 'PUT',
      url: '/api/dev/simulator',
      payload: { scenario: 'hang' },
    });

    expect(response.statusCode).toBe(404);
    expect(ErrorResponse.parse(response.json()).code).toBe('NOT_FOUND');
    await app.close();
  });
});
