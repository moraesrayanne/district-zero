import { describe, expect, it } from 'vitest';

import { HealthResponse } from './health';

describe('HealthResponse', () => {
  it('accepts { status: "ok" }', () => {
    expect(HealthResponse.safeParse({ status: 'ok' }).success).toBe(true);
  });

  it.each([{ status: 'down' }, { status: 'OK' }, {}, null])('rejects %j', (value) => {
    expect(HealthResponse.safeParse(value).success).toBe(false);
  });
});
