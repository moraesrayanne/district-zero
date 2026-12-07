import { HealthResponse } from '@dz/shared';
import { describe, expect, it } from 'vitest';

import { buildApp } from './http';

describe('GET /api/health', () => {
  it('answers 200 with the HealthResponse shape', async () => {
    const app = buildApp();

    const response = await app.inject({ method: 'GET', url: '/api/health' });

    expect(response.statusCode).toBe(200);
    expect(HealthResponse.safeParse(response.json()).success).toBe(true);
    await app.close();
  });
});
