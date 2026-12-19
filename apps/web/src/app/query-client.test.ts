import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/shared/api/errors';
import { onUnauthorized } from '@/shared/api/unauthorized';

import { createQueryClient, shouldRetry } from './query-client';

describe('shouldRetry', () => {
  it.each([
    new ApiError(400, 'VALIDATION_ERROR'),
    new ApiError(401, 'UNAUTHORIZED'),
    new ApiError(404, 'NOT_FOUND'),
    new ApiError(429, 'RATE_LIMITED'),
  ])('does not retry %j', (error) => {
    expect(shouldRetry(0, error)).toBe(false);
  });

  it.each([
    new ApiError(0, 'NETWORK_ERROR'),
    new ApiError(502, 'SERVICE_UNAVAILABLE'),
    new ApiError(500, 'INTERNAL_ERROR'),
    new ApiError(503, 'CONTROLLER_UNAVAILABLE'),
  ])('retries %j up to 2 times', (error) => {
    expect(shouldRetry(0, error)).toBe(true);
    expect(shouldRetry(1, error)).toBe(true);
    expect(shouldRetry(2, error)).toBe(false);
  });

  it('does not retry a programming error', () => {
    expect(shouldRetry(0, new Error('schema mismatch'))).toBe(false);
  });
});

describe('createQueryClient', () => {
  const unsubscribers: (() => void)[] = [];
  afterEach(() => {
    unsubscribers.splice(0).forEach((unsubscribe) => unsubscribe());
  });

  async function run(error: Error, kind: 'query' | 'mutation') {
    const client = createQueryClient();
    if (kind === 'query') {
      await client
        .fetchQuery({ queryKey: ['x'], queryFn: () => Promise.reject(error) })
        .catch(() => undefined);
      return;
    }
    await client
      .getMutationCache()
      .build(client, { mutationFn: () => Promise.reject(error) })
      .execute(undefined)
      .catch(() => undefined);
  }

  it.each(['query', 'mutation'] as const)('warns once about a 401 in a %s', async (kind) => {
    const listener = vi.fn();
    unsubscribers.push(onUnauthorized(listener));

    await run(new ApiError(401, 'UNAUTHORIZED'), kind);

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('stays quiet for other errors', async () => {
    const listener = vi.fn();
    unsubscribers.push(onUnauthorized(listener));

    await run(new ApiError(403, 'FORBIDDEN'), 'query');

    expect(listener).not.toHaveBeenCalled();
  });

  it('does not repeat a 4xx query and repeats NETWORK_ERROR', async () => {
    vi.useFakeTimers();
    try {
      const client = createQueryClient();
      const forbidden = vi.fn(() => Promise.reject(new ApiError(403, 'FORBIDDEN')));
      const offline = vi.fn(() => Promise.reject(new ApiError(0, 'NETWORK_ERROR')));

      const first = client
        .fetchQuery({ queryKey: ['a'], queryFn: forbidden })
        .catch(() => undefined);
      const second = client
        .fetchQuery({ queryKey: ['b'], queryFn: offline })
        .catch(() => undefined);
      await vi.runAllTimersAsync();
      await Promise.all([first, second]);

      expect(forbidden).toHaveBeenCalledTimes(1);
      expect(offline).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });
});
