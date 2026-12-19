import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { type DatabaseSync } from 'node:sqlite';

export const BACKUPS_FOLDER = 'backups';
export const KEPT_BACKUPS = 3;

const BACKUP_NAME = /^dashboard-\d{8}-\d{6}-pre-migration\.db$/;

function stamp(date: Date): string {
  const iso = date.toISOString();
  return `${iso.slice(0, 10).replaceAll('-', '')}-${iso.slice(11, 19).replaceAll(':', '')}`;
}

// A consistent copy (VACUUM INTO), never a plain file copy: with WAL the .db file alone can be
// stale. It sits in <data dir>/backups, next to the database, so the same volume holds it.
export function backupBeforeMigration(client: DatabaseSync, databaseFile: string, now: Date) {
  const folder = path.join(path.dirname(databaseFile), BACKUPS_FOLDER);
  mkdirSync(folder, { recursive: true });

  const target = path.join(folder, `dashboard-${stamp(now)}-pre-migration.db`);
  rmSync(target, { force: true });
  client.prepare('VACUUM INTO ?').run(target);

  const old = readdirSync(folder)
    .filter((name) => BACKUP_NAME.test(name))
    .sort()
    .slice(0, -KEPT_BACKUPS);
  for (const name of old) rmSync(path.join(folder, name), { force: true });
  return target;
}
