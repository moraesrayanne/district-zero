import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync, backup } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-orm/zod';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from './db';
import { users } from './schema';

const migrations = join(import.meta.dirname, 'migrations');

describe('drizzle + node:sqlite spike', () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'dz-spike-'));
    file = join(dir, 'dashboard.db');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('migrates on startup, is idempotent and keeps data across a restart', () => {
    const first = openDatabase(file, migrations);
    first.db
      .insert(users)
      .values({ username: 'admin', passwordHash: 'x', createdAt: new Date(1) })
      .run();
    first.client.close();

    const second = openDatabase(file, migrations);
    const rows = second.db.select().from(users).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.createdAt).toEqual(new Date(1));
    second.client.close();
  });

  it('uses WAL and busy_timeout', () => {
    const { client } = openDatabase(file, migrations);
    expect(client.prepare('PRAGMA journal_mode').get()).toEqual({ journal_mode: 'wal' });
    expect(client.prepare('PRAGMA busy_timeout').get()).toEqual({ timeout: 5000 });
    expect(client.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 });
    client.close();
  });

  it('runs a synchronous transaction that rolls back as a whole', () => {
    const { db, client } = openDatabase(file, migrations);
    db.insert(users).values({ username: 'admin', passwordHash: 'x', createdAt: new Date() }).run();

    const consume = (step: number) =>
      db.transaction((tx) => {
        const user = tx.select().from(users).where(eq(users.username, 'admin')).get();
        if (!user) throw new Error('missing user');
        if (user.lastTotpStep !== null && user.lastTotpStep >= step) throw new Error('replay');
        tx.update(users).set({ lastTotpStep: step }).where(eq(users.id, user.id)).run();
        return step;
      });

    expect(consume(10)).toBe(10);
    expect(() => consume(10)).toThrow('replay');
    expect(db.select().from(users).get()?.lastTotpStep).toBe(10);

    expect(() =>
      db.transaction((tx) => {
        tx.update(users).set({ lastTotpStep: 99 }).run();
        throw new Error('abort');
      }),
    ).toThrow('abort');
    expect(db.select().from(users).get()?.lastTotpStep).toBe(10);
    client.close();
  });

  it('makes a consistent copy while the database is open (VACUUM INTO and backup)', async () => {
    const { db, client } = openDatabase(file, migrations);
    db.insert(users).values({ username: 'admin', passwordHash: 'x', createdAt: new Date() }).run();

    const vacuumCopy = join(dir, 'vacuum.db');
    client.exec(`VACUUM INTO '${vacuumCopy}'`);
    const backupCopy = join(dir, 'backup.db');
    await backup(client, backupCopy);

    for (const copy of [vacuumCopy, backupCopy]) {
      const reader = new DatabaseSync(copy, { readOnly: true });
      expect(reader.prepare('SELECT count(*) AS n FROM users').get()).toEqual({ n: 1 });
      expect(reader.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' });
      reader.close();
    }
    expect(existsSync(`${vacuumCopy}-wal`)).toBe(false);
    client.close();
  });

  it('builds a Zod schema from the table', () => {
    const schema = createSelectSchema(users);
    const parsed = schema.parse({
      id: 1,
      username: 'admin',
      passwordHash: 'x',
      lastTotpStep: null,
      createdAt: new Date(),
    });
    expect(parsed.username).toBe('admin');
  });

  it('loads node:sqlite without printing a warning', () => {
    const result = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', "import 'node:sqlite'"],
      {
        encoding: 'utf8',
        // eslint-disable-next-line no-restricted-properties -- spike only: keep PATH, drop NODE_OPTIONS
        env: { PATH: process.env['PATH'] ?? '' },
      },
    );
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
  });
});
