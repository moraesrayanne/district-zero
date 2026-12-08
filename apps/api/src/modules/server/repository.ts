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
  onlineSince: Date | null;
  onlineSinceApprox: boolean;
  game: { buildId: string; branch: string | null; updatedAt: Date } | null;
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
        onlineSince: row.onlineSince,
        onlineSinceApprox: row.onlineSinceApprox,
        game:
          row.gameBuildId === null || row.gameUpdatedAt === null
            ? null
            : { buildId: row.gameBuildId, branch: row.gameBranch, updatedAt: row.gameUpdatedAt },
      };
    },
    async save({ game, ...observation }) {
      const columns = {
        ...observation,
        gameBuildId: game?.buildId ?? null,
        gameBranch: game?.branch ?? null,
        gameUpdatedAt: game?.updatedAt ?? null,
      };
      await db
        .insert(serverObservations)
        .values({ id: ROW_ID, ...columns })
        .onConflictDoUpdate({ target: serverObservations.id, set: columns });
    },
  };
}
