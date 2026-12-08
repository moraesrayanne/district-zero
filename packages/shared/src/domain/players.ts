import { z } from 'zod';

// Why the list is not known. The code only: no path and no text from the game.
export const PLAYERS_UNKNOWN_REASONS = [
  'SERVER_STATE_UNKNOWN',
  'LOG_NOT_FOUND',
  'LOG_UNREADABLE',
  'STALE',
] as const;

export const PlayersUnknownReason = z.enum(PLAYERS_UNKNOWN_REASONS);
export type PlayersUnknownReason = z.infer<typeof PlayersUnknownReason>;

const IsoUtc = z.iso.datetime();

// The SteamID of the player never appears here: it only pairs a join with a leave inside the API.
export const OnlinePlayer = z.strictObject({
  name: z.string().min(1),
  since: IsoUtc.nullable(),
});
export type OnlinePlayer = z.infer<typeof OnlinePlayer>;

// `known` with no players is a certainty (nobody is there); `unknown` is the absence of one, and
// whoever shuts the server down must not read it as an empty list.
export const OnlinePlayers = z.discriminatedUnion('certainty', [
  z.strictObject({
    certainty: z.literal('known'),
    players: z.array(OnlinePlayer),
    // Since when the list is empty in the current run (the start of the run when nobody came in);
    // null while someone is online, and when the container is stopped.
    emptySince: IsoUtc.nullable(),
    checkedAt: IsoUtc,
  }),
  z.strictObject({
    certainty: z.literal('unknown'),
    reason: PlayersUnknownReason,
    checkedAt: IsoUtc,
  }),
]);
export type OnlinePlayers = z.infer<typeof OnlinePlayers>;
