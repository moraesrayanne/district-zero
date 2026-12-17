import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

// One row per visit of a player: the name in the game and the two times, nothing else. The id of
// Steam, the IP and the position are on the same line of the log and are never stored. `left_at`
// is null while the player is online. The unique index makes the write repeatable: reading the
// file again from the start after a restart finds the same (name, joined_at) and adds nothing.
export const playerSessions = sqliteTable(
  'player_sessions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    joinedAt: integer('joined_at', { mode: 'timestamp_ms' }).notNull(),
    leftAt: integer('left_at', { mode: 'timestamp_ms' }),
  },
  (table) => [
    uniqueIndex('player_sessions_name_joined_at_idx').on(table.name, table.joinedAt),
    index('player_sessions_joined_at_idx').on(table.joinedAt),
  ],
);
