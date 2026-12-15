import { z } from 'zod';
import { Author } from '../domain/author';
import { OPERATION_KINDS, SERVER_STATUSES, START_STEPS } from '../domain/server-status';
import { SelfCheckFailure } from '../self-check';

const IsoUtc = z.iso.datetime();

// Update of the game or of the mods, in percent. Only while the status is `updating`.
export const ServerProgress = z.strictObject({
  percent: z.number().min(0).max(100),
});
export type ServerProgress = z.infer<typeof ServerProgress>;

export const ServerOperation = z.strictObject({
  id: z.number().int().positive(),
  kind: z.enum(OPERATION_KINDS),
  // The name of the executor step (`controller_stop`, `waiting_started`...): it becomes pt-BR text
  // in the web app, and a `write` plan names its own steps.
  step: z.string().min(1),
  requestedBy: Author,
  startedAt: IsoUtc,
});
export type ServerOperation = z.infer<typeof ServerOperation>;

// `start` has nothing to confirm: the body is an empty object, so a client never sends it blank.
export const StartServerBody = z.strictObject({});
export type StartServerBody = z.infer<typeof StartServerBody>;

// Without the field the request is refused: the panel must always say whether the person saw
// the list of players, so it cannot forget the rule. It asks a password of nobody (PAI-05).
export const StopServerBody = z.strictObject({ confirmPlayersOnline: z.boolean() });
export type StopServerBody = z.infer<typeof StopServerBody>;

export const RestartServerBody = StopServerBody;
export type RestartServerBody = StopServerBody;

// 202: the operation is accepted and saved; the progress comes by the `server.state` event.
export const PowerOperationResponse = z.strictObject({ operation: ServerOperation });
export type PowerOperationResponse = z.infer<typeof PowerOperationResponse>;

// What took the server to `problem`. It stays beside the status until the next power operation.
export const ServerIncident = z.strictObject({
  kind: z.enum(['unexpected_stop', 'unexpected_restart']),
  at: IsoUtc,
});
export type ServerIncident = z.infer<typeof ServerIncident>;

export const ServerBackup = z.strictObject({
  running: z.boolean(),
  since: IsoUtc.nullable(),
});
export type ServerBackup = z.infer<typeof ServerBackup>;

// The game installed on the disk, read from the appmanifest of the Steam app: the build number,
// the branch of the beta it follows and when Steam last updated it. null when it was never read.
export const ServerGame = z.strictObject({
  buildId: z.string().min(1),
  branch: z.string().min(1).nullable(),
  updatedAt: IsoUtc,
});
export type ServerGame = z.infer<typeof ServerGame>;

// The result of the self-check: only the logical name of the folder and the reason code.
export const ServerWrites = z.discriminatedUnion('blocked', [
  z.strictObject({ blocked: z.literal(false) }),
  z.strictObject({ blocked: z.literal(true), reasons: z.array(SelfCheckFailure).min(1) }),
]);
export type ServerWrites = z.infer<typeof ServerWrites>;

// Response of GET /api/server and data of the `server.state` event. It carries no log line.
export const ServerState = z.strictObject({
  status: z.enum(SERVER_STATUSES),
  statusSince: IsoUtc,
  step: z.enum(START_STEPS).nullable(),
  progress: ServerProgress.nullable(),
  operation: ServerOperation.nullable(),
  externalStart: z.boolean(),
  incident: ServerIncident.nullable(),
  game: ServerGame.nullable(),
  // Since when the status is `on` (the SERVER STARTED of the game); null in any other status. The
  // screen works the time out from it, so no event goes out every minute.
  onlineSince: IsoUtc.nullable(),
  // true when the exact moment was not seen and `onlineSince` is the start of the container.
  onlineSinceApprox: z.boolean(),
  backup: ServerBackup,
  writes: ServerWrites,
  simulated: z.boolean(),
  controller: z.enum(['ok', 'unreachable']),
  observedAt: IsoUtc,
});
export type ServerState = z.infer<typeof ServerState>;

// Why the start of the server failed: the time limit ended, the game stopped on its own before
// SERVER STARTED, or Docker kept restarting it without it ever getting there (`restart_loop`).
export const START_FAILURE_REASONS = ['timeout', 'exited', 'restart_loop'] as const;
export const StartFailureReason = z.enum(START_FAILURE_REASONS);
export type StartFailureReason = z.infer<typeof StartFailureReason>;

export const START_FAILURE_LINES_MAX = 100;

// The last lines are fetched when the screen enters "Falhou ao ligar", so they are not part of the
// `server.state` event. They went through the sanitizer: no secret value, no control character.
export const StartFailure = z.strictObject({
  reason: StartFailureReason,
  attemptStartedAt: IsoUtc,
  failedAt: IsoUtc,
  // The limit that applied; null when the game stopped before it ended.
  timeoutMinutes: z.number().int().positive().nullable(),
  lines: z.array(z.string()).max(START_FAILURE_LINES_MAX),
  // There were more lines in the attempt than the ones shown.
  truncated: z.boolean(),
});
export type StartFailure = z.infer<typeof StartFailure>;

// Response of GET /api/server/start-failure: null outside "Falhou ao ligar".
export const StartFailureResponse = z.strictObject({
  failure: StartFailure.nullable(),
});
export type StartFailureResponse = z.infer<typeof StartFailureResponse>;
