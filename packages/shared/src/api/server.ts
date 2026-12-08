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
  backup: ServerBackup,
  writes: ServerWrites,
  simulated: z.boolean(),
  controller: z.enum(['ok', 'unreachable']),
  observedAt: IsoUtc,
});
export type ServerState = z.infer<typeof ServerState>;
