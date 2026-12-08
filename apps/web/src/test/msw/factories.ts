import {
  ErrorResponse,
  HealthResponse,
  OnlinePlayers,
  PowerOperationResponse,
  ServerState,
  StartFailureResponse,
} from '@dz/shared';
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

const NOW = '2026-12-08T12:00:00.000Z';

// A server that is off, healthy and not simulated; each test overrides what it is about.
export const makeServerState = defineFactory(
  ServerState,
  () =>
    ({
      status: 'off',
      statusSince: NOW,
      step: null,
      progress: null,
      operation: null,
      externalStart: false,
      incident: null,
      game: { buildId: '1000001', branch: null, updatedAt: NOW },
      onlineSince: null,
      onlineSinceApprox: false,
      backup: { running: false, since: null },
      writes: { blocked: false },
      simulated: false,
      controller: 'ok',
      observedAt: NOW,
    }) as const,
);

// Nobody online, with certainty. `players` replaces the whole list.
export function makePlayers(names: string[] = []): OnlinePlayers {
  return OnlinePlayers.parse({
    certainty: 'known',
    players: names.map((name) => ({ name, since: NOW })),
    emptySince: names.length === 0 ? NOW : null,
    checkedAt: NOW,
  });
}

export const makePowerOperationResponse = defineFactory(
  PowerOperationResponse,
  () =>
    ({
      operation: {
        id: 1,
        kind: 'start',
        step: 'before_start',
        requestedBy: { kind: 'user', id: 1, name: 'Ray' },
        startedAt: NOW,
      },
    }) as const,
);

export const makeStartFailureResponse = defineFactory(
  StartFailureResponse,
  () => ({ failure: null }) as const,
);
