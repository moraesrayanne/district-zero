import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  DATABASE_FILE,
  openDatabase,
  type Database,
  type OpenDatabaseOptions,
} from './open-database';

export interface TestDatabase extends Database {
  folder: string;
  file: string;
  // Closes the connection and deletes the temporary folder, backups and -wal/-shm files included.
  cleanup(): void;
}

// A real file in a temporary folder (WAL needs one), already migrated. Not exported by index.ts:
// it is for tests only and must not end up in the bundle.
export function createTestDatabase(options: OpenDatabaseOptions = {}): TestDatabase {
  const folder = mkdtempSync(path.join(tmpdir(), 'dz-test-'));
  const file = path.join(folder, DATABASE_FILE);
  const database = openDatabase(file, options);

  return {
    ...database,
    folder,
    file,
    cleanup: () => {
      try {
        database.close();
      } catch {
        // Already closed by the test.
      }
      rmSync(folder, { recursive: true, force: true });
    },
  };
}
