import { eq } from 'drizzle-orm';
import { type Db } from '../../platform/db';
import { settings } from './schema';

export interface SettingWrite {
  at: Date;
  // The user who changed it; null when the system did.
  by: number | null;
}

export interface SettingsRepository {
  read(key: string): Promise<string | null>;
  // Reads the row, lets `decide` choose the new text (null keeps the row as it is) and writes it,
  // all in one transaction. Says what was there before and what is there now.
  change(
    key: string,
    decide: (current: string | null) => string | null,
    write: SettingWrite,
  ): Promise<{ previous: string | null; current: string | null }>;
}

export function createSettingsRepository(db: Db): SettingsRepository {
  return {
    async read(key) {
      const [row] = await db
        .select({ value: settings.value })
        .from(settings)
        .where(eq(settings.key, key))
        .limit(1);
      return row?.value ?? null;
    },

    change(key, decide, { at, by }) {
      // The driver is synchronous, so is the body of the transaction: two changes at the same
      // time run one after the other.
      return new Promise((resolve) => {
        resolve(
          db.transaction((tx) => {
            const row = tx
              .select({ value: settings.value })
              .from(settings)
              .where(eq(settings.key, key))
              .get();
            const previous = row?.value ?? null;
            const next = decide(previous);
            if (next === null) return { previous, current: previous };
            tx.insert(settings)
              .values({ key, value: next, updatedAt: at, updatedBy: by })
              .onConflictDoUpdate({
                target: settings.key,
                set: { value: next, updatedAt: at, updatedBy: by },
              })
              .run();
            return { previous, current: next };
          }),
        );
      });
    },
  };
}
