import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { type DatabaseSync } from 'node:sqlite';

export const MIGRATIONS_TABLE = '__drizzle_migrations';

// Bundled and unbundled, the migrations sit in a `migrations` folder next to this code: in the
// source tree it is platform/db/migrations, in the bundle build.mjs copies it to dist/migrations.
export const DEFAULT_MIGRATIONS_FOLDER = path.join(import.meta.dirname, 'migrations');

// Same rule as the Drizzle migrator: every sub-folder with a migration.sql is a migration, and
// the folder name (timestamp first) is both its identity and its order.
export function listLocalMigrations(folder: string): string[] {
  if (!existsSync(folder) || !statSync(folder).isDirectory()) {
    throw new Error(`pasta de migrações não encontrada: ${folder}`);
  }
  return readdirSync(folder, { withFileTypes: true })
    .filter(
      (entry) => entry.isDirectory() && existsSync(path.join(folder, entry.name, 'migration.sql')),
    )
    .map((entry) => entry.name)
    .sort();
}

export function listAppliedMigrations(client: DatabaseSync): string[] {
  const table = client
    .prepare("SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(MIGRATIONS_TABLE);
  if (!table) return [];

  const rows = client.prepare(`SELECT name FROM ${MIGRATIONS_TABLE} ORDER BY id`).all();
  return rows.flatMap((row) => (typeof row.name === 'string' ? [row.name] : []));
}
