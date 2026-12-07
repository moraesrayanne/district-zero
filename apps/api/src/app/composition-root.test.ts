import { ErrorResponse, HealthResponse } from '@dz/shared';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../platform/config';
import { createApp } from './composition-root';

function testConfig() {
  const result = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });
  if (!result.ok) throw new Error(result.problems.join('; '));
  return result.config;
}

describe('createApp', () => {
  it('builds the app from the configuration alone', async () => {
    const app = createApp(testConfig());

    const health = await app.inject({ method: 'GET', url: '/api/health' });
    const missing = await app.inject({ method: 'GET', url: '/api/nope' });

    expect(HealthResponse.safeParse(health.json()).success).toBe(true);
    expect(ErrorResponse.parse(missing.json()).code).toBe('NOT_FOUND');
    await app.close();
  });
});
