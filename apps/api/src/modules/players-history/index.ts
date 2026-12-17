import { type Db } from '../../platform/db';
import {
  createPlayerHistoryRetention as buildRetention,
  type PlayerHistoryRetention,
  type PlayerHistoryRetentionDeps,
} from './retention';
import { createPlayerSessionsRepository, type PlayerSessionsRepository } from './repository';

export {
  createIngestFrom,
  INGEST_FROM_KEY,
  type IngestFrom,
  type IngestFromStore,
} from './ingest-from';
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
