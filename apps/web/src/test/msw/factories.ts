import { ErrorResponse, HealthResponse } from '@dz/shared';
import { HeartbeatEvent } from '@dz/shared/events';
import type { z } from 'zod';

// Each factory builds the default object and runs it through the schema of `@dz/shared`, so a
// contract change breaks the simulated data together with the code instead of leaving it stale.
function defineFactory<TSchema extends z.ZodObject>(
  schema: TSchema,
  defaults: () => z.input<TSchema>,
) {
  return (overrides: Partial<z.input<TSchema>> = {}): z.output<TSchema> =>
    schema.parse({ ...(defaults() as object), ...overrides });
}

export const makeHealthResponse = defineFactory(HealthResponse, () => ({ status: 'ok' }) as const);

export const makeErrorResponse = defineFactory(
  ErrorResponse,
  () =>
    ({
      code: 'INTERNAL_ERROR',
      message: 'Synthetic error from the test factory',
    }) as const,
);

export const makeHeartbeatEvent = defineFactory(
  HeartbeatEvent,
  () =>
    ({
      type: 'heartbeat',
      data: { at: new Date().toISOString() },
    }) as const,
);
