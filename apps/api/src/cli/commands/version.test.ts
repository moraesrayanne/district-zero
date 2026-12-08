import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSystemClock } from '../../platform/clock';
import { openDatabase, DATABASE_FILE } from '../../platform/db';
import { createCapturedLogger } from '../../platform/logger';
import { type CliContext } from '../command';
import { createMemoryOutput } from '../test-output';
import { versionCommand } from './version';

let root: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'dz-cli-test-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function writeMigrations(names: string[]) {
  const folder = path.join(root, 'migrations');
  mkdirSync(folder, { recursive: true });
  for (const name of names) {
    mkdirSync(path.join(folder, name), { recursive: true });
    writeFileSync(
      path.join(folder, name, 'migration.sql'),
      `CREATE TABLE t_${name.replaceAll(/\W/g, '')} (id integer PRIMARY KEY);`,
    );
  }
  return folder;
}

async function runVersion(migrationsFolder: string) {
  const database = openDatabase(path.join(root, DATABASE_FILE), { migrationsFolder });
  const output = createMemoryOutput();
  const context = {
    db: database.db,
    output,
    version: '1.2.3',
    logger: createCapturedLogger({ env: 'test', logLevel: 'silent' }).logger,
    clock: createSystemClock(),
  } as unknown as CliContext;
  try {
    await versionCommand.run(context, { values: {}, positionals: [] });
  } finally {
    database.close();
  }
  return output.stdout();
}

describe('version command', () => {
  it('shows the API version and the last applied migration', async () => {
    const folder = writeMigrations(['20260101000000_first', '20260201000000_second']);

    const text = await runVersion(folder);

    expect(text).toContain('Versão da API: 1.2.3');
    expect(text).toContain('Última migração aplicada: 20260201000000_second');
  });

  it('says there is none when the database has no migration yet', async () => {
    const text = await runVersion(writeMigrations([]));

    expect(text).toContain('Última migração aplicada: nenhuma');
  });
});
