import { type Db } from '../../platform/db';
import {
  createPlayerHistoryRetention as buildRetention,
  type PlayerHistoryRetention,
  type PlayerHistoryRetentionDeps,
} from './retention';
import {
  createPlayerHistory as buildHistory,
  type PlayerHistory,
  type PlayerHistoryDeps,
} from './history';
import {
  createPlayerHistoryTimeline as buildTimeline,
  type PlayerHistoryTimeline,
  type PlayerHistoryTimelineDeps,
} from './timeline';
import { createPlayerSessionsRepository, type PlayerSessionsRepository } from './repository';

export {
  createIngestFrom,
  INGEST_FROM_KEY,
  type IngestFrom,
  type IngestFromStore,
} from './ingest-from';
export { PLAYER_NAME_MAX_LENGTH, type PlayerHistory } from './history';
export { createPlayerHistoryRoutes } from './routes';
export type { PlayerHistoryTimeline } from './timeline';
export type { PlayerHistoryRetention } from './retention';
export type { PlayerSessionsRepository } from './repository';

// The only thing other modules and the composition root know about the player history.
export function createPlayerSessions(db: Db): PlayerSessionsRepository {
  return createPlayerSessionsRepository(db);
}

export function createPlayerHistoryRetention(
  db: Db,
  deps: Omit<PlayerHistoryRetentionDeps, 'repository'>,
): PlayerHistoryRetention {
  return buildRetention({ ...deps, repository: createPlayerSessionsRepository(db) });
}

// What the players service feeds with the joins and leaves of the log.
export function createPlayerHistory(
  db: Db,
  deps: Omit<PlayerHistoryDeps, 'sessions'>,
): PlayerHistory {
  return buildHistory({ ...deps, sessions: createPlayerSessionsRepository(db) });
}

// The reading side: what the route of the history answers.
export function createPlayerHistoryTimeline(
  db: Db,
  deps: Omit<PlayerHistoryTimelineDeps, 'sessions'>,
): PlayerHistoryTimeline {
  return buildTimeline({ ...deps, sessions: createPlayerSessionsRepository(db) });
}
