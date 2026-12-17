import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { createCapturedLogger } from '../../platform/logger/capture';
import { createPlayerHistory, PLAYER_NAME_MAX_LENGTH, isKeepableName } from './history';
import { type IngestFrom } from './ingest-from';
import { createPlayerSessionsRepository } from './repository';
import { playerSessions } from './schema';

const FROM = new Date('2026-12-10T10:00:00.000Z');
const at = (time: string) => new Date(`2026-12-10T${time}.000Z`);

let database: TestDatabase;

beforeEach(() => {
  database = createTestDatabase();
});

afterEach(() => {
  database.cleanup();
});

function setup(ingestFrom: IngestFrom = { get: () => Promise.resolve(FROM) }) {
  const captured = createCapturedLogger({ env: 'test', logLevel: 'debug' });
  const history = createPlayerHistory({
    sessions: createPlayerSessionsRepository(database.db),
    ingestFrom,
    logger: captured.logger,
  });
  const rows = () =>
    database.db
      .select({
        name: playerSessions.name,
        joinedAt: playerSessions.joinedAt,
        leftAt: playerSessions.leftAt,
      })
      .from(playerSessions)
      .orderBy(playerSessions.id);
  return { history, captured, rows };
}

describe('the visits', () => {
  it('opens a visit on a join and closes it on a leave', async () => {
    const { history, rows } = setup();

    await history.record({ kind: 'joined', name: 'Jogador1', at: at('10:05:00') });
    expect(await rows()).toEqual([{ name: 'Jogador1', joinedAt: at('10:05:00'), leftAt: null }]);

    await history.record({ kind: 'left', name: 'Jogador1', at: at('10:35:00') });
    expect(await rows()).toEqual([
      { name: 'Jogador1', joinedAt: at('10:05:00'), leftAt: at('10:35:00') },
    ]);
  });

  it('leaves the same rows when the same events come twice', async () => {
    const { history, rows } = setup();
    const events = [
      { kind: 'joined', name: 'Jogador1', at: at('10:05:00') },
      { kind: 'left', name: 'Jogador1', at: at('10:35:00') },
      { kind: 'joined', name: 'Jogador1', at: at('11:00:00') },
    ] as const;

    for (const event of events) await history.record(event);
    const once = await rows();
    for (const event of events) await history.record(event);

    expect(await rows()).toEqual(once);
    expect(once).toHaveLength(2);
  });

  it('keeps no row for a leave with no join', async () => {
    const { history, rows } = setup();

    await history.record({ kind: 'left', name: 'Jogador1', at: at('10:35:00') });

    expect(await rows()).toEqual([]);
  });

  it('closes, at the time given, the visits that began before it and are still open', async () => {
    const { history, rows } = setup();
    await history.record({ kind: 'joined', name: 'Jogador1', at: at('10:05:00') });
    await history.record({ kind: 'joined', name: 'Jogador2', at: at('12:00:00') });

    await history.endOpenVisits(at('12:00:00'));

    expect((await rows()).map((row) => row.leftAt)).toEqual([at('12:00:00'), null]);
  });
});

describe('what is never kept', () => {
  it('ignores what the log wrote before the history was turned on', async () => {
    const { history, rows } = setup();

    await history.record({ kind: 'joined', name: 'Jogador1', at: at('09:59:59') });
    await history.record({ kind: 'left', name: 'Jogador1', at: at('10:30:00') });

    expect(await rows()).toEqual([]);
  });

  it('asks for the instant of the activation once, and again after a failure', async () => {
    let calls = 0;
    const { history, rows } = setup({
      get: () => {
        calls += 1;
        if (calls === 1) return Promise.reject(new Error('database is locked'));
        return Promise.resolve(FROM);
      },
    });

    await expect(
      history.record({ kind: 'joined', name: 'Jogador1', at: at('10:05:00') }),
    ).rejects.toThrow();
    await history.record({ kind: 'joined', name: 'Jogador1', at: at('10:05:00') });
    await history.record({ kind: 'joined', name: 'Jogador2', at: at('10:06:00') });

    expect(calls).toBe(2);
    expect(await rows()).toHaveLength(2);
  });

  it.each([
    ['empty', ''],
    ['only spaces', '   '],
    ['with a line break', 'Jogador\n1'],
    ['with a control character', 'Jogador\u0007'],
    ['too long', 'J'.repeat(PLAYER_NAME_MAX_LENGTH + 1)],
  ])('does not keep a name that is %s, and never logs it', async (_label, name) => {
    const { history, captured, rows } = setup();

    await history.record({ kind: 'joined', name, at: at('10:05:00') });

    expect(await rows()).toEqual([]);
    expect(captured.text()).toContain('a name of the players log was not kept');
    if (name.trim() !== '') expect(captured.text()).not.toContain(name.slice(0, 8));
  });

  it('keeps names with accents, symbols and the longest allowed size', async () => {
    const { history, rows } = setup();
    const names = ['Zé da Esquina', 'Jogador_1-[x]', 'Ñandú', 'J'.repeat(PLAYER_NAME_MAX_LENGTH)];

    for (const name of names) await history.record({ kind: 'joined', name, at: at('10:05:00') });

    expect((await rows()).map((row) => row.name)).toEqual(names);
    expect(names.every(isKeepableName)).toBe(true);
  });
});
