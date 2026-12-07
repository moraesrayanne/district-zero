import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFakeClock } from '../clock';
import { DatabaseStartupError } from './errors';
import { DEFAULT_MIGRATIONS_FOLDER, listLocalMigrations } from './migrations';
import { DATABASE_FILE, IN_MEMORY, openDatabase } from './open-database';
import { createTestDatabase } from './test-database';

let root: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'dz-db-test-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const CREATE_A = 'CREATE TABLE a (id integer PRIMARY KEY, label text);';
const CREATE_B = 'CREATE TABLE b (id integer PRIMARY KEY);';

function writeMigrations(migrations: Record<string, string>, name = 'migrations') {
  const folder = path.join(root, name);
  mkdirSync(folder, { recursive: true });
  for (const [migration, sql] of Object.entries(migrations)) {
    mkdirSync(path.join(folder, migration), { recursive: true });
    writeFileSync(path.join(folder, migration, 'migration.sql'), sql);
  }
  return folder;
}

function tables(client: DatabaseSync): string[] {
  const rows = client.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
  return rows.map((row) => String(row.name));
}

function pragma(client: DatabaseSync, name: string): unknown {
  return Object.values(client.prepare(`PRAGMA ${name}`).get() ?? {})[0];
}

describe('openDatabase', () => {
  it('creates a missing folder and database, migrates and uses WAL', () => {
    const file = path.join(root, 'data', 'nested', DATABASE_FILE);
    const migrationsFolder = writeMigrations({ '20260101000000_a': CREATE_A });

    const database = openDatabase(file, { migrationsFolder });

    expect(existsSync(file)).toBe(true);
    expect(pragma(database.client, 'journal_mode')).toBe('wal');
    expect(tables(database.client)).toContain('a');
    database.close();
  });

  it('sets synchronous, foreign keys and busy timeout', () => {
    const database = openDatabase(path.join(root, DATABASE_FILE), {
      migrationsFolder: writeMigrations({}),
    });

    expect(pragma(database.client, 'synchronous')).toBe(1);
    expect(pragma(database.client, 'foreign_keys')).toBe(1);
    expect(pragma(database.client, 'busy_timeout')).toBe(5000);
    database.close();
  });

  it('enforces foreign keys', () => {
    const migrationsFolder = writeMigrations({
      '20260101000000_parent_child':
        'CREATE TABLE parent (id integer PRIMARY KEY);\n--> statement-breakpoint\n' +
        'CREATE TABLE child (id integer PRIMARY KEY, parent_id integer NOT NULL REFERENCES parent(id));',
    });
    const database = openDatabase(path.join(root, DATABASE_FILE), { migrationsFolder });

    expect(() => database.client.exec('INSERT INTO child (parent_id) VALUES (99)')).toThrow(
      /FOREIGN KEY/,
    );
    database.close();
  });

  it('does not apply anything again when opened a second time', () => {
    const file = path.join(root, DATABASE_FILE);
    const migrationsFolder = writeMigrations({ '20260101000000_a': CREATE_A });
    const first = openDatabase(file, { migrationsFolder });
    first.client.exec("INSERT INTO a (label) VALUES ('kept')");
    const appliedAt = first.client.prepare('SELECT applied_at FROM __drizzle_migrations').all();
    first.close();

    const second = openDatabase(file, { migrationsFolder });

    expect(second.client.prepare('SELECT applied_at FROM __drizzle_migrations').all()).toEqual(
      appliedAt,
    );
    expect(second.client.prepare('SELECT label FROM a').all()).toEqual([{ label: 'kept' }]);
    expect(existsSync(path.join(root, 'backups'))).toBe(false);
    second.close();
  });

  it('applies only the new migrations to an existing database', () => {
    const file = path.join(root, DATABASE_FILE);
    openDatabase(file, {
      migrationsFolder: writeMigrations({ '20260101000000_a': CREATE_A }),
    }).close();

    const database = openDatabase(file, {
      migrationsFolder: writeMigrations({
        '20260101000000_a': CREATE_A,
        '20260102000000_b': CREATE_B,
      }),
    });

    expect(tables(database.client)).toEqual(expect.arrayContaining(['a', 'b']));
    database.close();
  });

  it('rolls back every pending migration when one has invalid SQL', () => {
    const file = path.join(root, DATABASE_FILE);
    const migrationsFolder = writeMigrations({
      '20260101000000_a': CREATE_A,
      '20260102000000_broken': `${CREATE_B}\n--> statement-breakpoint\nINSERT INTO missing VALUES (1);`,
    });

    expect(() => openDatabase(file, { migrationsFolder })).toThrow(
      /Falha ao aplicar as migrações.*missing/s,
    );

    const check = new DatabaseSync(file);
    expect(tables(check)).not.toContain('a');
    expect(tables(check)).not.toContain('b');
    expect(check.prepare('SELECT count(*) AS total FROM __drizzle_migrations').get()).toEqual({
      total: 0,
    });
    check.close();
  });

  it('refuses a database that has a migration the code does not know', () => {
    const file = path.join(root, DATABASE_FILE);
    openDatabase(file, {
      migrationsFolder: writeMigrations({
        '20260101000000_a': CREATE_A,
        '20260102000000_newer': CREATE_B,
      }),
    }).close();

    const open = () =>
      openDatabase(file, {
        migrationsFolder: writeMigrations({ '20260101000000_a': CREATE_A }, 'older'),
      });

    expect(open).toThrow(DatabaseStartupError);
    expect(open).toThrow(/20260102000000_newer.*mais nova/s);
  });

  it('fails with a clear message when the data folder cannot be created', () => {
    const blocker = path.join(root, 'not-a-folder');
    writeFileSync(blocker, '');

    expect(() =>
      openDatabase(path.join(blocker, DATABASE_FILE), { migrationsFolder: writeMigrations({}) }),
    ).toThrow(/Não foi possível usar a pasta de dados.*DZ_DATA_DIR/s);
  });

  it('fails with a clear message when the migrations folder is missing', () => {
    expect(() =>
      openDatabase(path.join(root, DATABASE_FILE), {
        migrationsFolder: path.join(root, 'nowhere'),
      }),
    ).toThrow(/pasta de migrações não encontrada/);
  });

  it('works in memory without WAL', () => {
    const database = openDatabase(IN_MEMORY, {
      migrationsFolder: writeMigrations({ '20260101000000_a': CREATE_A }),
    });

    expect(tables(database.client)).toContain('a');
    database.close();
  });

  it('finds the real migrations folder next to the source', () => {
    expect(() => listLocalMigrations(DEFAULT_MIGRATIONS_FOLDER)).not.toThrow();
  });
});

describe('copy before migrating', () => {
  const clock = createFakeClock(new Date('2026-03-04T05:06:07.000Z'));

  function migrationsUpTo(count: number) {
    const all: Record<string, string> = {};
    for (let index = 1; index <= count; index += 1) {
      const id = `2026010${index}000000_t${index}`;
      all[id] = `CREATE TABLE t${index} (id integer PRIMARY KEY);`;
    }
    return writeMigrations(all, `migrations-${count}`);
  }

  function backups() {
    const folder = path.join(root, 'backups');
    return existsSync(folder) ? readdirSync(folder).sort() : [];
  }

  it('does not copy a database that never had a migration', () => {
    openDatabase(path.join(root, DATABASE_FILE), {
      migrationsFolder: migrationsUpTo(1),
      clock,
    }).close();

    expect(backups()).toEqual([]);
  });

  it('copies a database with data before applying a new migration', () => {
    const file = path.join(root, DATABASE_FILE);
    const first = openDatabase(file, { migrationsFolder: migrationsUpTo(1), clock });
    first.client.exec('INSERT INTO t1 (id) VALUES (7)');
    first.close();

    openDatabase(file, { migrationsFolder: migrationsUpTo(2), clock }).close();

    expect(backups()).toEqual(['dashboard-20260304-050607-pre-migration.db']);
    const copy = new DatabaseSync(path.join(root, 'backups', backups()[0] ?? ''), {
      readOnly: true,
    });
    expect(copy.prepare('SELECT id FROM t1').all()).toEqual([{ id: 7 }]);
    expect(tables(copy)).not.toContain('t2');
    copy.close();
  });

  it('keeps only the 3 most recent copies', () => {
    const file = path.join(root, DATABASE_FILE);
    openDatabase(file, { migrationsFolder: migrationsUpTo(1), clock }).close();
    for (let count = 2; count <= 5; count += 1) {
      clock.advance(1000);
      openDatabase(file, { migrationsFolder: migrationsUpTo(count), clock }).close();
    }

    expect(backups()).toEqual([
      'dashboard-20260304-050609-pre-migration.db',
      'dashboard-20260304-050610-pre-migration.db',
      'dashboard-20260304-050611-pre-migration.db',
    ]);
  });

  it('keeps the copy but fails when the new migration is invalid', () => {
    const file = path.join(root, DATABASE_FILE);
    openDatabase(file, { migrationsFolder: migrationsUpTo(1), clock }).close();
    const broken = writeMigrations(
      {
        '20260101000000_t1': 'CREATE TABLE t1 (id integer PRIMARY KEY);',
        '20260102000000_bad': 'NOT SQL',
      },
      'broken',
    );

    expect(() => openDatabase(file, { migrationsFolder: broken, clock })).toThrow(
      DatabaseStartupError,
    );
    expect(backups()).toHaveLength(1);
  });
});

describe('createTestDatabase', () => {
  it('opens a migrated WAL database in a temporary folder and removes it', () => {
    const database = createTestDatabase({ migrationsFolder: writeMigrations({}) });

    expect(pragma(database.client, 'journal_mode')).toBe('wal');
    expect(existsSync(database.file)).toBe(true);

    database.cleanup();

    expect(existsSync(database.folder)).toBe(false);
  });
});
