import { eq } from 'drizzle-orm';
import { type Db } from '../../platform/db';
import { alertAcks } from './schema';

export interface AlertAcksRepository {
  // Keeps the first mark: false when the key was already marked (by this person or the other).
  insert(ack: { alertId: string; userId: number; ackedAt: Date }): Promise<boolean>;
  has(alertId: string): Promise<boolean>;
  keys(): Promise<Set<string>>;
}

export function createAlertAcksRepository(db: Db): AlertAcksRepository {
  return {
    async insert(ack) {
      const result = await db.insert(alertAcks).values(ack).onConflictDoNothing();
      return result.changes > 0;
    },

    async has(alertId) {
      const [row] = await db
        .select({ alertId: alertAcks.alertId })
        .from(alertAcks)
        .where(eq(alertAcks.alertId, alertId))
        .limit(1);
      return row !== undefined;
    },

    async keys() {
      const rows = await db.select({ alertId: alertAcks.alertId }).from(alertAcks);
      return new Set(rows.map((row) => row.alertId));
    },
  };
}
