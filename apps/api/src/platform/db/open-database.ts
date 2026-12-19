import { accessSync, constants, mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { migrate } from 'drizzle-orm/node-sqlite/migrator';
import { createSystemClock, type Clock } from '../clock';
import { type Logger } from '../logger';
import { backupBeforeMigration } from './backup';
import { DatabaseStartupError } from './errors';
import {
  DEFAULT_MIGRATIONS_FOLDER,
  listAppliedMigrations,
  listLocalMigrations,
} from './migrations';

export const DATABASE_FILE = 'dashboard.db';
export const IN_MEMORY = ':memory:';
export const BUSY_TIMEOUT_MS = 5000;

export interface OpenDatabaseOptions {
  migrationsFolder?: string;
  clock?: Clock;
  logger?: Pick<Logger, 'info'>;
}

export type Database = ReturnType<typeof createDatabase>;
// What the modules receive: the Drizzle instance, without the power to close the connection.
export type Db = Database['db'];

function createDatabase(client: DatabaseSync) {
  return { db: drizzle({ client }), client, close: () => client.close() };
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function prepareFolder(file: string) {
  const folder = path.dirname(file);
  try {
    mkdirSync(folder, { recursive: true });
    accessSync(folder, constants.W_OK);
  } catch (error) {
    throw new DatabaseStartupError(
      `Não foi possível usar a pasta de dados para gravar (${folder}): ${describe(error)}. ` +
        'Confira DZ_DATA_DIR e as permissões da pasta; sem o banco a API não funciona.',
      { cause: error },
    );
  }
}

function connect(file: string): DatabaseSync {
  const onDisk = file !== IN_MEMORY;
  if (onDisk) prepareFolder(file);

  let client: DatabaseSync;
  try {
    client = new DatabaseSync(file);
  } catch (error) {
    throw new DatabaseStartupError(`Não foi possível abrir o banco (${file}): ${describe(error)}`, {
      cause: error,
    });
  }

  try {
    // WAL first: the other pragmas are per connection and cheap, and a file system that cannot
    // do WAL has to fail here, before anything is written.
    const mode = client.prepare('PRAGMA journal_mode = WAL').get()?.journal_mode;
    if (onDisk && mode !== 'wal') {
      throw new Error(`o modo WAL não foi aceito (modo atual: ${String(mode)})`);
    }
    client.exec('PRAGMA synchronous = NORMAL');
    client.exec('PRAGMA foreign_keys = ON');
    client.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
  } catch (error) {
    client.close();
    throw new DatabaseStartupError(
      `Não foi possível configurar o banco (${file}): ${describe(error)}`,
      {
        cause: error,
      },
    );
  }
  return client;
}

function applyMigrations(
  database: Database,
  file: string,
  { migrationsFolder = DEFAULT_MIGRATIONS_FOLDER, clock, logger }: OpenDatabaseOptions,
) {
  const local = listLocalMigrations(migrationsFolder);
  const applied = listAppliedMigrations(database.client);

  const known = new Set(local);
  const unknown = applied.filter((name) => !known.has(name));
  if (unknown.length > 0) {
    throw new DatabaseStartupError(
      `O banco tem migrações que esta versão da API não conhece (${unknown.join(', ')}). ` +
        'Ele foi migrado por uma versão mais nova; volte para essa versão ou restaure uma cópia ' +
        'anterior (veja o runbook de volta atrás).',
    );
  }

  const done = new Set(applied);
  const pending = local.filter((name) => !done.has(name));
  if (pending.length === 0) return;

  // A database that never had a migration holds no data worth a copy.
  if (applied.length > 0 && file !== IN_MEMORY) {
    const copy = backupBeforeMigration(database.client, file, (clock ?? createSystemClock()).now());
    logger?.info({ copy }, 'database copied before migrating');
  }

  migrate(database.db, { migrationsFolder });
  logger?.info({ migrations: pending }, 'database migrated');
}

// Opens (and creates, if missing) the database, sets the pragmas and applies the pending
// migrations, all before the caller opens any port. Anything that goes wrong throws a
// DatabaseStartupError and leaves no open connection behind.
export function openDatabase(file: string, options: OpenDatabaseOptions = {}): Database {
  const database = createDatabase(connect(file));
  try {
    applyMigrations(database, file, options);
  } catch (error) {
    database.close();
    if (error instanceof DatabaseStartupError) throw error;
    throw new DatabaseStartupError(`Falha ao aplicar as migrações: ${describe(error)}`, {
      cause: error,
    });
  }
  return database;
}
