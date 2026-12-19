import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createActivity } from '../../modules/activity';
import { activity } from '../../modules/activity/schema';
import { createAuth, createLogin, createSessions } from '../../modules/auth';
import { LOCKOUT_MS, MAX_FAILED_ATTEMPTS } from '../../modules/auth/login-service';
import { CLI_RESET_REASON, TEMPORARY_PASSWORD_TTL_MS } from '../../modules/auth/service';
import { createFakeClock } from '../../platform/clock';
import { createPasswordHasher, createSecretCipher } from '../../platform/crypto';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { EventBus } from '../../platform/events';
import { createCapturedLogger } from '../../platform/logger';
import { type CliContext, type CliSession } from '../command';
import { runCli } from '../run';
import { createMemoryOutput } from '../test-output';
import { createScriptedPrompter } from '../test-prompt';
import { createUserCommand } from './create-user';
import { resetUserCommand } from './reset-user';

const NOW = new Date('2026-03-04T12:00:00.000Z');
const PASSWORD_PATTERN = /Senha temporária: ([A-Z2-9]{4}(?:-[A-Z2-9]{4}){3})\n/;

// Cheap parameters keep the suite fast.
const hasher = createPasswordHasher({ params: { memory: 64, passes: 1, parallelism: 1 } });
const cipher = createSecretCipher(Buffer.alloc(32, 7).toString('base64'));

let database: TestDatabase;

beforeEach(() => {
  database = createTestDatabase();
});

afterEach(() => {
  database.cleanup();
});

function setup(prompter = createScriptedPrompter()) {
  const output = createMemoryOutput();
  const captured = createCapturedLogger({ env: 'test', logLevel: 'trace' });
  const clock = createFakeClock(NOW);
  const activityService = createActivity(database.db, {
    clock,
    events: new EventBus(),
    logger: captured.logger,
  });
  const auth = createAuth(database.db, { clock, activity: activityService, hasher, cipher });
  const sessions = createSessions(database.db, { clock });
  const login = createLogin(database.db, {
    auth,
    sessions,
    hasher,
    clock,
    activity: activityService,
    logger: captured.logger,
  });
  const session: CliSession = {
    context: {
      auth,
      output,
      prompt: prompter,
      logger: captured.logger,
      clock,
      db: database.db,
    } as unknown as CliContext,
    close: () => undefined,
  };
  const run = (...argv: string[]) =>
    runCli(argv, { commands: [createUserCommand, resetUserCommand], output, open: () => session });
  return { run, output, captured, clock, sessions, login, prompter };
}

type Setup = ReturnType<typeof setup>;

const passwordOf = (setupResult: Setup) => {
  const matches = [...setupResult.output.stdout().matchAll(new RegExp(PASSWORD_PATTERN, 'g'))];
  return matches.at(-1)?.[1] ?? '';
};

interface UserRow {
  id: number;
  password_hash: string;
  must_change_password: number;
  temporary_password_expires_at: number | null;
  totp_secret: string | null;
  totp_pending_secret: string | null;
  totp_pending_expires_at: number | null;
  totp_last_step: number | null;
  failed_attempts: number;
  locked_until: number | null;
  password_changed_at: number;
  updated_at: number;
}
const userRow = () =>
  database.client
    .prepare('SELECT * FROM users WHERE username = ?')
    .get('ana') as unknown as UserRow;
const sessionRows = () =>
  database.client
    .prepare('SELECT user_id, revoked_at, revoked_reason FROM sessions ORDER BY id')
    .all() as { user_id: number; revoked_at: number | null; revoked_reason: string | null }[];

// An account as it is after some use: 2FA on, a pending secret, a lock and two open sessions.
async function createUsedAccount(s: Setup, username = 'ana') {
  await s.run('create-user', username);
  const temporaryPassword = passwordOf(s);
  const secret = cipher.encrypt('JBSWY3DPEHPK3PXP');
  database.client
    .prepare(
      `UPDATE users SET must_change_password = 0, temporary_password_expires_at = NULL,
         totp_secret = ?, totp_pending_secret = ?, totp_pending_expires_at = ?,
         totp_last_step = 12345, failed_attempts = 3, locked_until = ?
       WHERE username = ?`,
    )
    .run(secret, secret, NOW.getTime() + 60_000, NOW.getTime() + LOCKOUT_MS, username);
  const user = database.client
    .prepare('SELECT id FROM users WHERE username = ?')
    .get(username) as unknown as { id: number };
  await s.sessions.create(user.id, 'active');
  await s.sessions.create(user.id, 'active');
  return { userId: user.id, temporaryPassword };
}

describe('reset-user', () => {
  it('takes the account back to the state of a new one and ends both sessions', async () => {
    const s = setup();
    const { userId } = await createUsedAccount(s);
    s.clock.advance(60_000);
    const now = s.clock.now().getTime();

    expect(await s.run('reset-user', 'ana', '--yes')).toBe(0);

    expect(userRow()).toMatchObject({
      must_change_password: 1,
      temporary_password_expires_at: now + TEMPORARY_PASSWORD_TTL_MS,
      totp_secret: null,
      totp_pending_secret: null,
      totp_pending_expires_at: null,
      totp_last_step: null,
      failed_attempts: 0,
      locked_until: null,
      password_changed_at: now,
      updated_at: now,
    });
    expect(sessionRows()).toEqual([
      { user_id: userId, revoked_at: now, revoked_reason: CLI_RESET_REASON },
      { user_id: userId, revoked_at: now, revoked_reason: CLI_RESET_REASON },
    ]);
  });

  it('leaves the sessions of other accounts and the ones already ended as they were', async () => {
    const s = setup();
    const { userId } = await createUsedAccount(s);
    const other = await createUsedAccount(s, 'bia');
    s.clock.advance(1000);
    const ended = (await s.sessions.create(userId, 'active')).token;
    const resolved = await s.sessions.resolve(ended);
    if (resolved.kind !== 'valid') throw new Error('expected a valid session');
    await s.sessions.revoke(resolved.session.id, 'logout');
    s.clock.advance(1000);

    await s.run('reset-user', 'ana', '--yes');

    const byUser = (id: number) => sessionRows().filter((row) => row.user_id === id);
    expect(byUser(userId).map((row) => row.revoked_reason)).toEqual([
      'cli_reset',
      'cli_reset',
      'logout',
    ]);
    expect(byUser(other.userId).map((row) => row.revoked_reason)).toEqual([null, null]);
    expect(
      database.client.prepare('SELECT totp_secret FROM users WHERE username = ?').get('bia'),
    ).not.toEqual({ totp_secret: null });
  });

  it('refuses the old temporary password and accepts the new one', async () => {
    const s = setup();
    const { temporaryPassword: before } = await createUsedAccount(s);

    await s.run('reset-user', 'ana', '--yes');
    const after = passwordOf(s);

    expect(after).not.toBe(before);
    await expect(
      s.login.login({ username: 'ana', password: before }, { origin: {} }),
    ).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    await expect(
      s.login.login({ username: 'ana', password: after }, { origin: {} }),
    ).resolves.toMatchObject({ next: 'first_access' });
  });

  it('makes the next login a first access, even for an account that had 2FA', async () => {
    const s = setup();
    await createUsedAccount(s);
    // Generated here and never written down: the password the person chose at their first access.
    const chosen = randomBytes(12).toString('base64url');
    database.client
      .prepare('UPDATE users SET password_hash = ?, failed_attempts = 0, locked_until = NULL')
      .run(await hasher.hash(chosen));
    const before = await s.login.login({ username: 'ana', password: chosen }, { origin: {} });
    expect(before.next).toBe('totp');

    await s.run('reset-user', 'ana', '--yes');
    await expect(
      s.login.login({ username: 'ana', password: chosen }, { origin: {} }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    const after = await s.login.login({ username: 'ana', password: passwordOf(s) }, { origin: {} });

    expect(after.next).toBe('first_access');
    expect(await s.sessions.resolve(after.session.token)).toMatchObject({
      kind: 'valid',
      session: { stage: 'first_access' },
    });
  });

  it('unlocks the account and clears the failed attempts, so the new password logs in at once', async () => {
    const s = setup();
    await createUsedAccount(s);
    expect(MAX_FAILED_ATTEMPTS).toBeGreaterThan(3);

    await s.run('reset-user', 'ana', '--yes');

    const result = await s.login.login(
      { username: 'ana', password: passwordOf(s) },
      { origin: {} },
    );
    expect(result.next).toBe('first_access');
  });

  it('is safe to run twice: the second password replaces the first', async () => {
    const s = setup();
    await createUsedAccount(s);

    await s.run('reset-user', 'ana', '--yes');
    const first = passwordOf(s);
    await s.run('reset-user', 'ana', '--yes');
    const second = passwordOf(s);

    expect(second).not.toBe(first);
    await expect(
      s.login.login({ username: 'ana', password: first }, { origin: {} }),
    ).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    await expect(
      s.login.login({ username: 'ana', password: second }, { origin: {} }),
    ).resolves.toMatchObject({ next: 'first_access' });
  });

  it('records user.reset as the System with the source and the user id, nothing else', async () => {
    const s = setup();
    const { userId } = await createUsedAccount(s);
    s.clock.advance(5000);

    await s.run('reset-user', 'ana', '--yes');

    const rows = await database.db.select().from(activity);
    expect(rows.at(-1)).toEqual({
      id: 2,
      at: s.clock.now(),
      actorUserId: null,
      action: 'user.reset',
      details: { source: 'cli', userId },
      ip: null,
    });
  });

  it('shows the user, the password, the expiry, the sessions and the next step, in Portuguese', async () => {
    const s = setup();
    await createUsedAccount(s);
    const before = s.output.stdout().length;

    await s.run('reset-user', 'Ana', '--yes');

    const screen = s.output.stdout().slice(before);
    expect(screen).toContain('Senha e 2FA redefinidos: ana\n');
    expect(screen).toMatch(PASSWORD_PATTERN);
    expect(screen).toContain('Válida até: 07/03/2026 09:00 (horário de Brasília)');
    expect(screen).toContain('Sessões encerradas: 2\n');
    expect(screen).toContain('a pessoa refaz o primeiro acesso e cadastra o celular de novo.');
    expect(s.output.stderr()).toBe('');
  });

  it('shows the password once and keeps it out of the log, the activity and the database', async () => {
    const s = setup();
    await createUsedAccount(s);
    const before = s.output.stdout().length;

    await s.run('reset-user', 'ana', '--yes');

    const password = PASSWORD_PATTERN.exec(s.output.stdout().slice(before))?.[1] ?? '';
    expect(password).not.toBe('');
    expect(s.output.stdout().slice(before).split(password)).toHaveLength(2);
    expect(s.output.stderr()).not.toContain(password);
    expect(s.captured.text()).not.toContain(password);
    const everything = JSON.stringify([
      database.client.prepare('SELECT * FROM users').all(),
      database.client.prepare('SELECT * FROM activity').all(),
      database.client.prepare('SELECT * FROM sessions').all(),
    ]);
    expect(everything).not.toContain(password);
    expect(everything).not.toContain(password.replaceAll('-', ''));
  });

  it('exits 1 for an unknown user, without asking and without changing anything', async () => {
    const s = setup(createScriptedPrompter({ interactive: true, answer: true }));
    await createUsedAccount(s);
    const snapshot = JSON.stringify([userRow(), sessionRows()]);
    const activityBefore = await database.db.select().from(activity);

    for (const name of ['nobody', 'ab', 'a b']) {
      expect(await s.run('reset-user', name, '--yes')).toBe(1);
      expect(await s.run('reset-user', name)).toBe(1);
    }

    expect(s.output.stderr()).toContain('O usuário "nobody" não existe.');
    expect(s.prompter.questions).toEqual([]);
    expect(JSON.stringify([userRow(), sessionRows()])).toBe(snapshot);
    expect(await database.db.select().from(activity)).toEqual(activityBefore);
  });

  it('without a terminal and without --yes exits 1 and changes nothing; with --yes it runs', async () => {
    const s = setup(createScriptedPrompter({ interactive: false }));
    await createUsedAccount(s);
    const snapshot = JSON.stringify([userRow(), sessionRows()]);
    const activityBefore = await database.db.select().from(activity);

    expect(await s.run('reset-user', 'ana')).toBe(1);

    expect(s.output.stderr()).toContain('Sem terminal interativo: use --yes para confirmar.');
    expect(s.prompter.questions).toEqual([]);
    expect(JSON.stringify([userRow(), sessionRows()])).toBe(snapshot);
    expect(await database.db.select().from(activity)).toEqual(activityBefore);

    expect(await s.run('reset-user', 'ana', '-y')).toBe(0);
    expect(userRow().must_change_password).toBe(1);
  });

  it('asks in Portuguese on a terminal and does nothing unless the answer is yes', async () => {
    const declined = setup(createScriptedPrompter({ interactive: true, answer: false }));
    await createUsedAccount(declined);
    const snapshot = JSON.stringify([userRow(), sessionRows()]);

    expect(await declined.run('reset-user', 'ana')).toBe(1);

    expect(declined.prompter.questions).toEqual([
      'Redefinir a senha e o 2FA de ana? Isso encerra todas as sessões dela.',
    ]);
    expect(declined.output.stderr()).toContain('Nada foi alterado.');
    expect(JSON.stringify([userRow(), sessionRows()])).toBe(snapshot);

    const accepted = setup(createScriptedPrompter({ interactive: true, answer: true }));
    expect(await accepted.run('reset-user', 'ana')).toBe(0);
    expect(userRow().must_change_password).toBe(1);
  });

  it('does not ask when --yes is given, even on a terminal', async () => {
    const s = setup(createScriptedPrompter({ interactive: true, answer: false }));
    await createUsedAccount(s);

    expect(await s.run('reset-user', 'ana', '--yes')).toBe(0);
    expect(s.prompter.questions).toEqual([]);
  });

  it('exits 2 without the name, and shows the option in the help', async () => {
    const s = setup();

    expect(await s.run('reset-user')).toBe(2);
    expect(s.output.stderr()).toContain('Falta informar: usuário.');

    expect(await s.run('reset-user', '--help')).toBe(0);
    expect(s.output.stdout()).toContain('Uso: cli reset-user <usuário> [opções]');
    expect(s.output.stdout()).toContain('-y, --yes');
  });
});
