// Never import this from the web app: it must stay out of the browser bundle.
import { z } from 'zod';

export const ControllerHealthResponse = z.object({
  status: z.literal('ok'),
});
export type ControllerHealthResponse = z.infer<typeof ControllerHealthResponse>;

export const CONTROLLER_ROUTES = {
  health: { method: 'GET', path: '/health' },
  state: { method: 'GET', path: '/state' },
  stats: { method: 'GET', path: '/stats' },
  start: { method: 'POST', path: '/start' },
  stop: { method: 'POST', path: '/stop' },
  restart: { method: 'POST', path: '/restart' },
  logs: { method: 'GET', path: '/logs' },
} as const;

export const CONTROLLER_AUTH_HEADER = 'Authorization';
export const CONTROLLER_AUTH_SCHEME = 'Bearer';
export const CONTROLLER_LOGS_CONTENT_TYPE = 'application/x-ndjson';

// The `t=` value Docker waits before killing the container on stop and restart.
export const STOP_GRACE_SECONDS = 120;

// Stop is synchronous: the response only arrives once the container has stopped,
// so its timeout must exceed STOP_GRACE_SECONDS.
export const CONTROLLER_TIMEOUTS_MS = {
  default: 15_000,
  start: 30_000,
  stop: 150_000,
  restart: 150_000,
} as const;

const isoDate = z.iso.datetime({ precision: 3 });

export const ContainerStatus = z.enum([
  'created',
  'running',
  'paused',
  'restarting',
  'removing',
  'exited',
  'dead',
]);
export type ContainerStatus = z.infer<typeof ContainerStatus>;

// Deliberately has no environment, mounts, labels or command: Docker's inspect output
// carries them and they can hold server passwords.
export const ContainerState = z.strictObject({
  status: ContainerStatus,
  running: z.boolean(),
  // Docker reports "never" as 0001-01-01T00:00:00Z; the controller turns it into null.
  startedAt: isoDate.nullable(),
  finishedAt: isoDate.nullable(),
  exitCode: z.int().nullable(),
  oomKilled: z.boolean(),
  restartCount: z.int().nonnegative(),
  observedAt: isoDate,
});
export type ContainerState = z.infer<typeof ContainerState>;

export const ContainerStats = z.strictObject({
  observedAt: isoDate,
  // Same calculation as `docker stats`: 100 is one full core, so the ceiling is onlineCpus * 100.
  cpuPercent: z.number().nonnegative(),
  onlineCpus: z.int().positive(),
  memoryBytes: z.int().nonnegative(),
  memoryLimitBytes: z.int().nonnegative(),
  // Totals since the container started; rates are computed by the caller between two samples.
  networkRxBytes: z.int().nonnegative(),
  networkTxBytes: z.int().nonnegative(),
});
export type ContainerStats = z.infer<typeof ContainerStats>;

// `changed` is false when Docker had nothing to do (starting a running container, stopping a
// stopped one).
export const PowerResult = z.strictObject({
  changed: z.boolean(),
});
export type PowerResult = z.infer<typeof PowerResult>;

export const LOGS_TAIL_DEFAULT = 200;
export const LOGS_TAIL_MAX = 5000;

// Parses the query string as an object of strings, hence the text conversions.
export const LogsQuery = z.strictObject({
  since: isoDate.optional(),
  tail: z.coerce.number().int().min(1).max(LOGS_TAIL_MAX).default(LOGS_TAIL_DEFAULT),
  follow: z.stringbool().default(false),
});
export type LogsQuery = z.infer<typeof LogsQuery>;

// Counted in characters because the contract cannot depend on Node's Buffer or TextEncoder.
export const LOG_LINE_MAX_LENGTH = 16_384;

// On the wire: one JSON object per line (NDJSON). The text can contain player names and IPs:
// this contract only carries it, whoever stores or shows it decides what to redact.
export const LogLine = z.strictObject({
  stream: z.enum(['stdout', 'stderr']),
  at: isoDate,
  text: z.string().max(LOG_LINE_MAX_LENGTH),
});
export type LogLine = z.infer<typeof LogLine>;

// Internal codes: the API translates them to its own and never forwards them to the browser.
export const ControllerErrorCode = z.enum([
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'NOT_FOUND',
  'CONTAINER_NOT_FOUND',
  'CONTAINER_NOT_RUNNING',
  'TOO_MANY_STREAMS',
  'INTERNAL_ERROR',
  'DOCKER_ERROR',
  'DOCKER_UNAVAILABLE',
  'DOCKER_TIMEOUT',
]);
export type ControllerErrorCode = z.infer<typeof ControllerErrorCode>;

export const CONTROLLER_ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  UNAUTHORIZED: 401,
  NOT_FOUND: 404,
  CONTAINER_NOT_FOUND: 404,
  CONTAINER_NOT_RUNNING: 409,
  TOO_MANY_STREAMS: 429,
  INTERNAL_ERROR: 500,
  DOCKER_ERROR: 502,
  DOCKER_UNAVAILABLE: 503,
  DOCKER_TIMEOUT: 504,
} as const satisfies Record<ControllerErrorCode, number>;

export const ControllerError = z.strictObject({
  code: ControllerErrorCode,
  message: z.string(),
});
export type ControllerError = z.infer<typeof ControllerError>;
