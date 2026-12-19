import {
  ActivityItem,
  ActivityPage,
  AutoShutdownState,
  ErrorResponse,
  HealthResponse,
  MetricSample,
  MetricsHistoryResponse,
  OnlinePlayers,
  PendingChange,
  PlayerHistoryPage,
  PlayerSession,
  PowerOperationResponse,
  ServerState,
  SessionInfo,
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

// The function on, the server off: nothing to count. `status` and `settings` are replaced whole.
export const makeAutoShutdownState = defineFactory(
  AutoShutdownState,
  () =>
    ({
      settings: { enabled: true, minutes: 30 },
      status: { phase: 'idle' },
      lastIdleStopAt: null,
      serverNow: new Date().toISOString(),
    }) as const,
);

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

const GIB = 1024 ** 3;

// A recent sample of a running server; `at` is the instant of the test unless it says otherwise.
export const makeMetricSample = defineFactory(
  MetricSample,
  () =>
    ({
      at: new Date().toISOString(),
      state: 'running',
      cpu: 37.5,
      memUsed: 3 * GIB,
      memLimit: 8 * GIB,
      netRx: 1500,
      netTx: 6000,
      diskUsed: 40 * GIB,
      diskTotal: 100 * GIB,
    }) as const,
);

const STEP_SECONDS = { '1h': 5, '24h': 120, '7d': 900 } as const;

interface HistoryOptions {
  range?: keyof typeof STEP_SECONDS;
  // How many points the window has (a real one has 720, 720 or 672: a test needs far fewer).
  points?: number;
  // The window ends with the point of this instant.
  endsAt?: number;
  cpu?: (index: number) => number | null;
}

// The history in the columns of the contract, a server that ran the whole window.
export function makeMetricsHistory({
  range = '1h',
  points = 12,
  endsAt = Date.now(),
  cpu = () => 20,
}: HistoryOptions = {}): MetricsHistoryResponse {
  const stepMs = STEP_SECONDS[range] * 1000;
  const to = (Math.floor(endsAt / stepMs) + 1) * stepMs;
  const from = to - points * stepMs;
  const column = (value: (index: number) => number | null) =>
    Array.from({ length: points }, (_, index) => value(index));
  return MetricsHistoryResponse.parse({
    range,
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
    stepSeconds: STEP_SECONDS[range],
    at: column((index) => from + index * stepMs),
    cpu: column(cpu),
    memUsed: column(() => 3 * GIB),
    memLimit: column(() => 8 * GIB),
    netRx: column(() => 1500),
    netTx: column(() => 6000),
    diskUsed: column(() => 40 * GIB),
    diskTotal: column(() => 100 * GIB),
    gaps: [],
  });
}

let nextSessionId = 1;

// A session of the account: Chrome on Windows, opened an hour ago, not the one in use.
export const makeSessionInfo = defineFactory(SessionInfo, () => {
  const now = Date.now();
  return {
    id: nextSessionId++,
    current: false,
    createdAt: new Date(now - 3_600_000).toISOString(),
    lastUsedAt: new Date(now - 600_000).toISOString(),
    browser: 'Chrome',
    os: 'Windows',
  };
});

let nextActivityId = 1;

// An action of the Sistema (starting the server), recorded now; `id` counts up by itself.
export const makeActivityItem = defineFactory(
  ActivityItem,
  () =>
    ({
      id: nextActivityId++,
      at: new Date().toISOString(),
      author: { kind: 'system' },
      action: 'server.start',
      details: { operationId: 1, result: 'succeeded' },
    }) as const,
);

export function makeActivityPage(
  items: z.input<typeof ActivityItem>[] = [],
  nextCursor: string | null = null,
) {
  return ActivityPage.parse({ items, nextCursor });
}

// A visit of a player who is online now (no leave); the name and the time are invented.
export const makePlayerSession = defineFactory(
  PlayerSession,
  () =>
    ({
      name: 'Jogador1',
      joinedAt: new Date().toISOString(),
      leftAt: null,
    }) as const,
);

export function makePlayerHistoryPage(
  items: z.input<typeof PlayerSession>[] = [],
  nextCursor: string | null = null,
) {
  return PlayerHistoryPage.parse({
    items,
    nextCursor,
    serverNow: new Date().toISOString(),
    retentionDays: 90,
  });
}

let nextChangeId = 1;

// A pending install of an invented mod, by a person, saved now; `id` counts up by itself.
export const makePendingChange = defineFactory(PendingChange, (): z.input<typeof PendingChange> => {
  const id = nextChangeId++;
  return {
    id,
    intent: {
      type: 'mod.install',
      workshopId: String(1000000000 + id),
      title: 'Mod de exemplo',
      modIds: [`SampleMod${id}`],
      maps: [],
      requires: [],
    },
    author: { kind: 'user', id: 1, name: 'ana' },
    createdAt: new Date().toISOString(),
  };
});
