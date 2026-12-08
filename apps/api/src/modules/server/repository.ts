import { type ServerStatus } from '@dz/shared';
import { eq } from 'drizzle-orm';
import { type Db } from '../../platform/db';
import { serverObservations } from './schema';

const ROW_ID = 1;

export interface SavedObservation {
  startedAt: Date | null;
  restartCount: number;
  lastStatus: ServerStatus;
  updatedAt: Date;
}

export interface ObservationsRepository {
  load(): Promise<SavedObservation | null>;
  save(observation: SavedObservation): Promise<void>;
}

export function createObservationsRepository(db: Db): ObservationsRepository {
  return {
    async load() {
      const [row] = await db
        .select()
        .from(serverObservations)
        .where(eq(serverObservations.id, ROW_ID))
        .limit(1);
      if (!row) return null;
      return {
        startedAt: row.startedAt,
        restartCount: row.restartCount,
        lastStatus: row.lastStatus,
        updatedAt: row.updatedAt,
      };
    },
    async save(observation) {
      await db
        .insert(serverObservations)
        .values({ id: ROW_ID, ...observation })
        .onConflictDoUpdate({ target: serverObservations.id, set: observation });
    },
  };
}
