import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createActivity } from '../../modules/activity';
import { activity } from '../../modules/activity/schema';
import { createAuth, createSessions } from '../../modules/auth';
import { createFakeClock } from '../../platform/clock';
import { createPasswordHasher, createSecretCipher } from '../../platform/crypto';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { EventBus } from '../../platform/events';
import { createCapturedLogger } from '../../platform/logger';
import { type CliContext, type CliSession } from '../command';
import { runCli } from '../run';
import { createMemoryOutput } from '../test-output';
import { createUserCommand } from './create-user';
import { setRoleCommand } from './set-role';

const NOW = new Date('2026-03-04T12:00:00.000Z');

const hasher = createPasswordHasher({ params: { memory: 64, passes: 1, parallelism: 1 } });
const cipher = createSecretCipher(Buffer.alloc(32, 7).toString('base64'));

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
  const activityService = createActivity(database.db, {
    clock,
    events: new EventBus(),
    logger: captured.logger,
  });
  const auth = createAuth(database.db, { clock, activity: activityService, hasher, cipher });
  const sessions = createSessions(database.db, { clock });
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
    runCli(argv, { commands: [createUserCommand, setRoleCommand], output, open: () => session });
  return { run, output, sessions };
}

const roleOf = (username: string) =>
  database.client.prepare('SELECT role FROM users WHERE username = ?').get(username)?.role;
const activityRows = () => database.db.select().from(activity);

describe('set-role', () => {
  it('turns an Administrator into an Operator while another Administrator remains', async () => {
    const { run, output } = setup();
    await run('create-user', 'ana');
    await run('create-user', 'bia');

    expect(await run('set-role', 'bia', 'operator')).toBe(0);

    expect(roleOf('bia')).toBe('operator');
    expect(roleOf('ana')).toBe('admin');
    expect(output.stdout()).toContain('Perfil de bia mudou de Administrador para Operador.');
  });

  it('promotes an Operator to Administrator', async () => {
    const { run } = setup();
    await run('create-user', 'ana');
    await run('create-user', 'bia', '--role', 'operator');

    expect(await run('set-role', 'bia', 'admin')).toBe(0);

    expect(roleOf('bia')).toBe('admin');
  });

  it('records the change as the System, with the source, the user id and the two profiles', async () => {
    const { run } = setup();
    await run('create-user', 'ana');
    await run('create-user', 'bia');

    await run('set-role', 'bia', 'operator');

    const rows = await activityRows();
    const changed = rows.at(-1);
    const [, bia] = database.client.prepare('SELECT id FROM users ORDER BY id').all();
    expect(changed).toEqual({
      id: 3,
      at: NOW,
      actorUserId: null,
      action: 'user.role_changed',
      details: { source: 'cli', userId: bia?.id, from: 'admin', to: 'operator' },
      ip: null,
    });
    expect(JSON.stringify(rows)).not.toContain('bia"');
  });

  it('refuses to demote the only Administrator, and changes and records nothing', async () => {
    const { run, output } = setup();
    await run('create-user', 'ana');
    await run('create-user', 'bia', '--role', 'operator');
    const before = (await activityRows()).length;

    expect(await run('set-role', 'ana', 'operator')).toBe(1);

    expect(output.stderr()).toContain('único Administrador');
    expect(roleOf('ana')).toBe('admin');
    expect(await activityRows()).toHaveLength(before);
  });

  it('says so and records nothing when the user already has the profile', async () => {
    const { run, output } = setup();
    await run('create-user', 'ana');
    const before = (await activityRows()).length;

    expect(await run('set-role', 'ana', 'admin')).toBe(0);

    expect(output.stdout()).toContain('ana já é Administrador. Nada foi alterado.');
    expect(await activityRows()).toHaveLength(before);
  });

  it('exits 1 for an unknown user and for an unknown profile, without changing anything', async () => {
    const { run, output } = setup();
    await run('create-user', 'ana');
    await run('create-user', 'bia');

    expect(await run('set-role', 'zoe', 'operator')).toBe(1);
    expect(output.stderr()).toContain('O usuário "zoe" não existe.');
    expect(await run('set-role', 'bia', 'root')).toBe(1);
    expect(output.stderr()).toContain('Perfil inválido');
    expect(roleOf('bia')).toBe('admin');
  });

  it('exits 2 when the profile is missing', async () => {
    const { run, output } = setup();

    expect(await run('set-role', 'bia')).toBe(2);

    expect(output.stderr()).toContain('Falta informar: perfil.');
  });

  it('takes effect on a session that is already open, with no new login', async () => {
    const { run, sessions } = setup();
    await run('create-user', 'ana');
    await run('create-user', 'bia');
    const [, bia] = database.client.prepare('SELECT id FROM users ORDER BY id').all();
    const { token } = await sessions.create(Number(bia?.id), 'active');

    await run('set-role', 'bia', 'operator');

    expect(await sessions.resolve(token)).toMatchObject({
      kind: 'valid',
      session: { username: 'bia', role: 'operator' },
    });
  });
});
