import type { ErrorCode } from '@dz/shared';
import { describe, expect, it } from 'vitest';

import { makeErrorResponse, makeHealthResponse, makeHeartbeatEvent } from './factories';

describe('factories', () => {
  it('build the default object', () => {
    expect(makeHealthResponse()).toEqual({ status: 'ok' });
    expect(makeErrorResponse().code).toBe('INTERNAL_ERROR');
    expect(makeHeartbeatEvent().type).toBe('heartbeat');
  });

  it('apply the overrides', () => {
    expect(makeErrorResponse({ code: 'CONFLICT' }).code).toBe('CONFLICT');
    expect(makeHeartbeatEvent({ data: { at: '2026-01-01T00:00:00.000Z' } }).data.at).toBe(
      '2026-01-01T00:00:00.000Z',
    );
  });

  it('throw when the data is outside the schema', () => {
    expect(() => makeErrorResponse({ code: 'NOT_A_CODE' as ErrorCode })).toThrow();
    expect(() => makeHeartbeatEvent({ data: { at: 'yesterday' } })).toThrow();
  });
});
