import { type Db } from '../../platform/db';
import { modLoadChecks, type MOD_LOAD_STATUSES } from './schema';

export type ModLoadStatus = (typeof MOD_LOAD_STATUSES)[number];

export interface ModLoadCheck {
  modId: string;
  status: ModLoadStatus;
}

export interface SavedLoadChecks {
  checks: ModLoadCheck[];
  // null when nothing was ever saved.
  checkedAt: Date | null;
}

export interface ModLoadRepository {
  load(): Promise<SavedLoadChecks>;
  // Takes the place of everything saved, in one transaction.
  replace(input: {
    runId: string;
    checkedAt: Date;
    checks: readonly ModLoadCheck[];
  }): Promise<void>;
}

export function createModLoadRepository(db: Db): ModLoadRepository {
  return {
    async load() {
      const rows = await db.select().from(modLoadChecks);
      const first = rows[0];
      return {
        checks: rows.map(({ modId, status }) => ({ modId, status })),
        checkedAt: first?.checkedAt ?? null,
      };
    },

    replace({ runId, checkedAt, checks }) {
      // The driver is synchronous, so is the body of the transaction.
      return new Promise((resolve) => {
        db.transaction((tx) => {
          tx.delete(modLoadChecks).run();
          if (checks.length === 0) return;
          tx.insert(modLoadChecks)
            .values(checks.map(({ modId, status }) => ({ modId, status, checkedAt, runId })))
            .run();
        });
        resolve();
      });
    },
  };
}
