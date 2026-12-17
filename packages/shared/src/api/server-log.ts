import { z } from 'zod';

export const SERVER_LOG_TAIL_DEFAULT = 500;
export const SERVER_LOG_TAIL_MAX = 1000;
// Open streams of the log at the same time, for the whole dashboard. The controller accepts four
// and the supervisor uses one of them.
export const SERVER_LOG_STREAMS_MAX = 2;

export const SERVER_LOG_LEVELS = ['info', 'warn', 'error'] as const;
export const ServerLogLevel = z.enum(SERVER_LOG_LEVELS);
export type ServerLogLevel = z.infer<typeof ServerLogLevel>;

// Query of GET /api/server/log: how many of the last lines come first.
export const ServerLogQuery = z.strictObject({
  tail: z.coerce.number().int().min(1).max(SERVER_LOG_TAIL_MAX).default(SERVER_LOG_TAIL_DEFAULT),
});
export type ServerLogQuery = z.infer<typeof ServerLogQuery>;

// Data of the `line` event. `id` grows by one inside a connection, from 1; a connection that
// opens again starts over and the screen replaces what it had. The text is already filtered.
export const ServerLogLine = z.strictObject({
  id: z.number().int().positive(),
  at: z.iso.datetime(),
  stream: z.enum(['stdout', 'stderr']),
  level: ServerLogLevel,
  text: z.string(),
});
export type ServerLogLine = z.infer<typeof ServerLogLine>;

// Data of the `status` event: sent when the stream opens with the server running and, last, when
// the log ends because the server is off (after that the API closes the stream).
export const ServerLogStatus = z.strictObject({ serverRunning: z.boolean() });
export type ServerLogStatus = z.infer<typeof ServerLogStatus>;
