import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_MIGRATIONS_FOLDER, listLocalMigrations } from '../../platform/db/migrations';
import { DATABASE_FILE, openDatabase } from '../../platform/db/open-database';

const ROLE_MIGRATION = '_add_user_role';

let root: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'dz-role-migration-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function copyMigrationsBeforeTheRole(): string {
  const folder = path.join(root, 'before');
  for (const name of listLocalMigrations(DEFAULT_MIGRATIONS_FOLDER)) {
    if (name.endsWith(ROLE_MIGRATION)) continue;
    cpSync(path.join(DEFAULT_MIGRATIONS_FOLDER, name), path.join(folder, name), {
      recursive: true,
    });
  }
  return folder;
}

describe('the migration that adds the profile of the user', () => {
  it('leaves every user that already existed as admin', () => {
    const file = path.join(root, DATABASE_FILE);
    const before = openDatabase(file, { migrationsFolder: copyMigrationsBeforeTheRole() });
    const insert = before.client.prepare(
      `INSERT INTO users (username, password_hash, must_change_password, password_changed_at,
                          created_at, updated_at)
       VALUES (?, 'x', 0, 1, 1, 1)`,
    );
    insert.run('ana');
    insert.run('bia');
    before.close();

    const after = openDatabase(file);

    const rows = after.client.prepare('SELECT username, role FROM users ORDER BY id').all();
    expect(rows).toEqual([
      { username: 'ana', role: 'admin' },
      { username: 'bia', role: 'admin' },
    ]);
    after.close();
  });

  it('makes the column required and limited to the two known profiles', () => {
    const database = openDatabase(path.join(root, DATABASE_FILE));
    const column = database.client
      .prepare("SELECT \"notnull\" AS required FROM pragma_table_info('users') WHERE name = 'role'")
      .get();

    expect(column).toEqual({ required: 1 });
    const insert = (role: string | null) =>
      database.client
        .prepare(
          `INSERT INTO users (username, password_hash, must_change_password, role,
                              password_changed_at, created_at, updated_at)
           VALUES ('ana', 'x', 0, ?, 1, 1, 1)`,
        )
        .run(role);
    expect(() => insert(null)).toThrow();
    expect(() => insert('root')).toThrow();
    database.close();
  });
});
