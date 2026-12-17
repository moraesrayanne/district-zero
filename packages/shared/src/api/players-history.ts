import { z } from 'zod';
import { PLAYER_HISTORY_RETENTION_DAYS } from '../domain/players-history';

export const PLAYER_HISTORY_DEFAULT_DAYS = 7;
export const PLAYER_HISTORY_PAGE_SIZE = 100;
export const PLAYER_HISTORY_PAGE_MAX = 200;

// GET /api/players/history. `days` goes back from now (up to the retention); `cursor` is the
// `nextCursor` of the previous page, opaque to the client. There is no filter by name on purpose:
// nothing typed by the person reaches the query.
export const PlayerHistoryQuery = z.strictObject({
  days: z.coerce
    .number()
    .int()
    .min(1)
    .max(PLAYER_HISTORY_RETENTION_DAYS)
    .default(PLAYER_HISTORY_DEFAULT_DAYS),
  cursor: z.string().min(1).max(100).optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(PLAYER_HISTORY_PAGE_MAX)
    .default(PLAYER_HISTORY_PAGE_SIZE),
});
export type PlayerHistoryQuery = z.infer<typeof PlayerHistoryQuery>;

// One visit: the name in the game and the two times, and nothing else. The strict object keeps the
// SteamID, the IP and the position out even if one slipped into the data. `leftAt` is null while
// the player is online.
export const PlayerSession = z.strictObject({
  name: z.string().min(1),
  joinedAt: z.iso.datetime(),
  leftAt: z.iso.datetime().nullable(),
});
export type PlayerSession = z.infer<typeof PlayerSession>;

// Newest first. `serverNow` lets the screen say "online now" and the length of a visit without
// trusting the clock of the browser; `retentionDays` is what the screen says it keeps.
export const PlayerHistoryPage = z.strictObject({
  items: z.array(PlayerSession),
  nextCursor: z.string().nullable(),
  serverNow: z.iso.datetime(),
  retentionDays: z.number().int().positive(),
});
export type PlayerHistoryPage = z.infer<typeof PlayerHistoryPage>;
