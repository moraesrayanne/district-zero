import { ErrorResponse, HealthResponse } from '@dz/shared';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../platform/config';
import { createApp } from './composition-root';

const SECRET = 'segredo-de-teste-com-mais-de-trinta-e-dois-caracteres';

function configOf(env: Record<string, string> = {}) {
  const result = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent', ...env });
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
