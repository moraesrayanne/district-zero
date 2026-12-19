import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createActivity } from '../../modules/activity';
import { activity } from '../../modules/activity/schema';
import { createAuth } from '../../modules/auth';
import { TEMPORARY_PASSWORD_TTL_MS } from '../../modules/auth/service';
import { createFakeClock } from '../../platform/clock';
import { createPasswordHasher, createSecretCipher } from '../../platform/crypto';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { EventBus } from '../../platform/events';
import { createCapturedLogger } from '../../platform/logger';
import { type CliContext, type CliSession } from '../command';
import { runCli } from '../run';
import { createMemoryOutput } from '../test-output';
import { createUserCommand } from './create-user';

const NOW = new Date('2026-03-04T12:00:00.000Z');
const PASSWORD_PATTERN = /Senha temporária: ([A-Z2-9]{4}(?:-[A-Z2-9]{4}){3})\n/;

let database: TestDatabase;

beforeEach(() => {
  database = createTestDatabase();
});

afterEach(() => {
  database.cleanup();
});

function setup() {
  const output = createMemoryOutput();
  const captured = createCapturedLogger({ env: 'test', logLevel: 'trace' });
  const clock = createFakeClock(NOW);
  const hasher = createPasswordHasher();
  const activityService = createActivity(database.db, {
    clock,
    events: new EventBus(),
    logger: captured.logger,
  });
  const cipher = createSecretCipher(Buffer.alloc(32, 7).toString('base64'));
  const auth = createAuth(database.db, { clock, activity: activityService, hasher, cipher });
  const session: CliSession = {
    context: {
      auth,
      output,
      logger: captured.logger,
      clock,
      db: database.db,
    } as unknown as CliContext,
    close: () => undefined,
  };
  const run = (...argv: string[]) =>
    runCli(argv, { commands: [createUserCommand], output, open: () => session });
  return { run, output, captured, hasher };
}

const userRows = () => database.client.prepare('SELECT * FROM users').all();

describe('create-user', () => {
  it('stores the account with only the hash, the flag and the 72 hours of validity', async () => {
    const { run, output, hasher } = setup();

    expect(await run('create-user', 'ana')).toBe(0);

    const [row, ...others] = userRows();
    expect(others).toEqual([]);
    expect(row).toMatchObject({
      username: 'ana',
      must_change_password: 1,
      temporary_password_expires_at: NOW.getTime() + TEMPORARY_PASSWORD_TTL_MS,
      totp_secret: null,
      totp_pending_secret: null,
      totp_last_step: null,
      failed_attempts: 0,
      locked_until: null,
      password_changed_at: NOW.getTime(),
      created_at: NOW.getTime(),
      updated_at: NOW.getTime(),
    });
    expect(String(row?.password_hash)).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);

    const shown = PASSWORD_PATTERN.exec(output.stdout())?.[1];
    expect(shown).toBeDefined();
    expect(await hasher.verify(String(row?.password_hash), shown ?? '')).toBe(true);
  });

  it('shows the user, the password, the expiry and the next step, in Portuguese', async () => {
    const { run, output } = setup();

    await run('create-user', 'ana');

    const screen = output.stdout();
    expect(screen).toContain('Usuário criado: ana\n');
    // 72 hours after 12:00 UTC is 09:00 in Brasília, three days later.
    expect(screen).toContain('Válida até: 07/03/2026 09:00 (horário de Brasília)');
    expect(screen).toContain('entre no dashboard com esta senha para fazer o primeiro acesso.');
    expect(output.stderr()).toBe('');
  });

  it('shows the password once and keeps it out of the log, the activity and the database', async () => {
    const { run, output, captured } = setup();

    await run('create-user', 'ana');

    const password = PASSWORD_PATTERN.exec(output.stdout())?.[1] ?? '';
    expect(password).not.toBe('');
    expect(output.stdout().split(password)).toHaveLength(2);
    expect(output.stderr()).not.toContain(password);
    expect(captured.text()).not.toContain(password);
    const everything = JSON.stringify([
      database.client.prepare('SELECT * FROM users').all(),
      database.client.prepare('SELECT * FROM activity').all(),
      database.client.prepare('SELECT * FROM sessions').all(),
    ]);
    expect(everything).not.toContain(password);
    expect(everything).not.toContain(password.replaceAll('-', ''));
  });

  it('gives two accounts different passwords and different hashes', async () => {
    const { run, output } = setup();

    await run('create-user', 'ana');
    await run('create-user', 'bia');

    const passwords = [...output.stdout().matchAll(new RegExp(PASSWORD_PATTERN, 'g'))];
    expect(passwords).toHaveLength(2);
    expect(passwords[0]?.[1]).not.toBe(passwords[1]?.[1]);
    const hashes = userRows().map((row) => row.password_hash);
    expect(new Set(hashes).size).toBe(2);
  });

  it('records user.created as the System with the source and the user id, nothing else', async () => {
    const { run } = setup();

    await run('create-user', 'ana');

    const [user] = userRows();
    expect(await database.db.select().from(activity)).toEqual([
      {
        id: 1,
        at: NOW,
        actorUserId: null,
        action: 'user.created',
        details: { source: 'cli', userId: user?.id, role: 'admin' },
        ip: null,
      },
    ]);
  });

  it('creates an Administrator by default and an Operator with --role operator', async () => {
    const { run, output } = setup();

    expect(await run('create-user', 'ana')).toBe(0);
    expect(await run('create-user', 'bia', '--role', 'operator')).toBe(0);

    const roles = database.client.prepare('SELECT username, role FROM users ORDER BY id').all();
    expect(roles).toEqual([
      { username: 'ana', role: 'admin' },
      { username: 'bia', role: 'operator' },
    ]);
    expect(output.stdout()).toContain('Perfil: Administrador\n');
    expect(output.stdout()).toContain('Perfil: Operador\n');
    const [, operator] = await database.db.select().from(activity);
    expect(operator).toMatchObject({
      action: 'user.created',
      details: { source: 'cli', role: 'operator' },
    });
  });

  it('exits 1 for a profile that does not exist, and creates nothing', async () => {
    const { run, output } = setup();

    expect(await run('create-user', 'ana', '--role', 'root')).toBe(1);

    expect(output.stderr()).toContain('Perfil inválido');
    expect(userRows()).toEqual([]);
  });

  it('writes the name in lowercase, as the login will read it', async () => {
    const { run, output } = setup();

    expect(await run('create-user', 'Ana.Silva')).toBe(0);

    expect(userRows().map((row) => row.username)).toEqual(['ana.silva']);
    expect(output.stdout()).toContain('Usuário criado: ana.silva');
  });

  it('exits 1 for a name that already exists, in any case, and creates nothing more', async () => {
    const { run, output } = setup();
    await run('create-user', 'ana');

    expect(await run('create-user', 'ANA')).toBe(1);

    expect(output.stderr()).toContain('O usuário "ana" já existe.');
    expect(userRows()).toHaveLength(1);
    expect(await database.db.select().from(activity)).toHaveLength(1);
  });

  it('lets the UNIQUE constraint decide when two creations race', async () => {
    const first = setup();
    const second = setup();

    const codes = await Promise.all([
      first.run('create-user', 'ana'),
      second.run('create-user', 'ana'),
    ]);

    expect(codes.toSorted()).toEqual([0, 1]);
    expect(userRows()).toHaveLength(1);
    const failed = codes[0] === 1 ? first : second;
    expect(failed.output.stderr()).toContain('O usuário "ana" já existe.');
    expect(failed.output.stdout()).toBe('');
  });

  it('exits 1 for an invalid name and writes nothing', async () => {
    const { run, output } = setup();

    for (const name of ['an', 'a'.repeat(33), 'ana silva', 'ana@casa', 'ação']) {
      expect(await run('create-user', name)).toBe(1);
    }

    expect(output.stderr()).toContain('Nome de usuário inválido');
    expect(output.stdout()).toBe('');
    expect(userRows()).toEqual([]);
    expect(await database.db.select().from(activity)).toEqual([]);
  });

  it('exits 2 without the name, and shows the name in the help', async () => {
    const { run, output } = setup();

    expect(await run('create-user')).toBe(2);
    expect(output.stderr()).toContain('Falta informar: usuário.');

    expect(await run('create-user', '--help')).toBe(0);
    expect(output.stdout()).toContain('Uso: cli create-user <usuário> [opções]');
  });
});
