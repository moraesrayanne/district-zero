import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { createPlayerSessionsRepository, type PlayerSessionsRepository } from './repository';
import { playerSessions } from './schema';

let database: TestDatabase;
let repository: PlayerSessionsRepository;

beforeEach(() => {
  database = createTestDatabase();
  repository = createPlayerSessionsRepository(database.db);
});

afterEach(() => {
  database.cleanup();
});

const at = (time: string) => new Date(`2026-12-10T${time}.000Z`);
const rows = () => database.db.select().from(playerSessions).orderBy(playerSessions.id);

describe('open', () => {
  it('stores the name and the time of the join, with the leave still empty', async () => {
    expect(await repository.open({ name: 'Jogador1', joinedAt: at('10:00:00') })).toBe(true);

    expect(await rows()).toEqual([
      { id: 1, name: 'Jogador1', joinedAt: at('10:00:00'), leftAt: null },
    ]);
  });

  it('keeps one row when the same join is written twice', async () => {
    await repository.open({ name: 'Jogador1', joinedAt: at('10:00:00') });

    expect(await repository.open({ name: 'Jogador1', joinedAt: at('10:00:00') })).toBe(false);
    expect(await rows()).toHaveLength(1);
  });

  it('keeps two rows for the same name at different times and for two names at the same time', async () => {
    await repository.open({ name: 'Jogador1', joinedAt: at('10:00:00') });
    await repository.open({ name: 'Jogador1', joinedAt: at('12:00:00') });
    await repository.open({ name: 'Jogador2', joinedAt: at('10:00:00') });

    expect(await rows()).toHaveLength(3);
  });

  it('has no column for anything but the name and the times', () => {
    const columns = database.client.prepare('PRAGMA table_info(player_sessions)').all();

    expect(columns.map((column) => column.name)).toEqual(['id', 'name', 'joined_at', 'left_at']);
  });
});

describe('close', () => {
  it('writes the time of the leave in the open visit of the name', async () => {
    await repository.open({ name: 'Jogador1', joinedAt: at('10:00:00') });

    expect(await repository.close({ name: 'Jogador1', leftAt: at('10:30:00') })).toBe(true);

    expect((await rows())[0]?.leftAt).toEqual(at('10:30:00'));
  });

  it('creates no row for a leave with no known join', async () => {
    expect(await repository.close({ name: 'Jogador1', leftAt: at('10:30:00') })).toBe(false);
    expect(await rows()).toEqual([]);
  });

  it('closes the latest open visit, and a second leave closes nothing more', async () => {
    await repository.open({ name: 'Jogador1', joinedAt: at('10:00:00') });
    await repository.close({ name: 'Jogador1', leftAt: at('10:30:00') });
    await repository.open({ name: 'Jogador1', joinedAt: at('11:00:00') });

    expect(await repository.close({ name: 'Jogador1', leftAt: at('11:20:00') })).toBe(true);
    expect(await repository.close({ name: 'Jogador1', leftAt: at('11:20:00') })).toBe(false);
    expect((await rows()).map((row) => row.leftAt)).toEqual([at('10:30:00'), at('11:20:00')]);
  });

  it('does not close a visit that started after the leave, so reading the file again changes nothing', async () => {
    await repository.open({ name: 'Jogador1', joinedAt: at('10:00:00') });
    await repository.close({ name: 'Jogador1', leftAt: at('10:30:00') });
    await repository.open({ name: 'Jogador1', joinedAt: at('11:00:00') });
    const before = await rows();

    // The file read again from the start: the first join and the first leave come back.
    await repository.open({ name: 'Jogador1', joinedAt: at('10:00:00') });
    expect(await repository.close({ name: 'Jogador1', leftAt: at('10:30:00') })).toBe(false);

    expect(await rows()).toEqual(before);
    expect(before[1]?.leftAt).toBeNull();
  });

  it('only closes the visit of the name it was asked for', async () => {
    await repository.open({ name: 'Jogador1', joinedAt: at('10:00:00') });
    await repository.open({ name: 'Jogador2', joinedAt: at('10:05:00') });

    await repository.close({ name: 'Jogador2', leftAt: at('10:30:00') });

    expect((await rows()).map((row) => row.leftAt)).toEqual([null, at('10:30:00')]);
  });
});

describe('closeOpenBefore', () => {
  it('ends the open visits that began before the time, and only those', async () => {
    await repository.open({ name: 'Jogador1', joinedAt: at('09:00:00') });
    await repository.open({ name: 'Jogador2', joinedAt: at('09:30:00') });
    await repository.close({ name: 'Jogador2', leftAt: at('09:40:00') });
    await repository.open({ name: 'Jogador3', joinedAt: at('11:00:00') });
    await repository.open({ name: 'Jogador4', joinedAt: at('12:00:00') });

    expect(await repository.closeOpenBefore(at('11:00:00'))).toBe(1);

    expect((await rows()).map((row) => row.leftAt)).toEqual([
      at('11:00:00'),
      at('09:40:00'),
      null,
      null,
    ]);
  });

  it('does nothing when no visit is open', async () => {
    expect(await repository.closeOpenBefore(at('11:00:00'))).toBe(0);
  });
});

describe('purgeBefore', () => {
  it('deletes what started before the cutoff and keeps the rest', async () => {
    await repository.open({ name: 'Jogador1', joinedAt: at('09:00:00') });
    await repository.open({ name: 'Jogador2', joinedAt: at('10:00:00') });
    await repository.open({ name: 'Jogador3', joinedAt: at('11:00:00') });

    expect(await repository.purgeBefore(at('10:00:00'))).toBe(1);

    expect((await rows()).map((row) => row.name)).toEqual(['Jogador2', 'Jogador3']);
  });

  it('deletes in batches until nothing old is left', async () => {
    for (let minute = 10; minute < 17; minute += 1) {
      await repository.open({ name: 'Jogador1', joinedAt: at(`08:${minute}:00`) });
    }
    await repository.open({ name: 'Jogador2', joinedAt: at('12:00:00') });

    expect(await repository.purgeBefore(at('09:00:00'), 3)).toBe(7);

    expect((await rows()).map((row) => row.name)).toEqual(['Jogador2']);
  });

  it('deletes nothing from an empty table', async () => {
    expect(await repository.purgeBefore(at('10:00:00'))).toBe(0);
  });
});
