import { desc, eq } from 'drizzle-orm';
import { type Db } from '../../platform/db';
import { backupRuns, type BACKUP_RUN_STATUSES } from './schema';

export type BackupRunStatus = (typeof BACKUP_RUN_STATUSES)[number];

export interface BackupRunRecord {
  key: string;
  status: BackupRunStatus;
  reason: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  observedAt: Date;
}

export interface BackupRunsRepository {
  // Inserts or updates the row of the key; says what status it had before (null: first time).
  upsert(record: BackupRunRecord): Promise<{ previous: BackupRunStatus | null }>;
  lastSuccessAt(): Promise<Date | null>;
}

export function createBackupRunsRepository(db: Db): BackupRunsRepository {
  return {
    upsert(record) {
      // The driver is synchronous, so is the body of the transaction.
      return new Promise((resolve) => {
        const previous = db.transaction((tx) => {
          const before = tx
            .select({ status: backupRuns.status })
            .from(backupRuns)
            .where(eq(backupRuns.key, record.key))
            .get();
          tx.insert(backupRuns)
            .values(record)
            .onConflictDoUpdate({
              target: backupRuns.key,
              set: {
                status: record.status,
                reason: record.reason,
                startedAt: record.startedAt,
                finishedAt: record.finishedAt,
                observedAt: record.observedAt,
              },
            })
            .run();
          return before?.status ?? null;
        });
        resolve({ previous });
      });
    },

    async lastSuccessAt() {
      const [row] = await db
        .select({ finishedAt: backupRuns.finishedAt })
        .from(backupRuns)
        .where(eq(backupRuns.status, 'ok'))
        .orderBy(desc(backupRuns.finishedAt))
        .limit(1);
      return row?.finishedAt ?? null;
    },
  };
}
