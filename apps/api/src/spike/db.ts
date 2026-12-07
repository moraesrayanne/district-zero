import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { migrate } from 'drizzle-orm/node-sqlite/migrator';
import * as schema from './schema';

export function openDatabase(path: string, migrationsFolder: string) {
  const client = new DatabaseSync(path);
  client.exec('PRAGMA journal_mode = WAL');
  client.exec('PRAGMA busy_timeout = 5000');
  client.exec('PRAGMA foreign_keys = ON');
  client.exec('PRAGMA synchronous = NORMAL');
  const db = drizzle({ client });
  migrate(db, { migrationsFolder });
  return { db, client, schema };
}
