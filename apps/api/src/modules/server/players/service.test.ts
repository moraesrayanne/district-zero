import { appendFileSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { type OnlinePlayers } from '@dz/shared';
import { type DzEvent } from '@dz/shared/events';
import { afterEach, describe, expect, it } from 'vitest';
import { readSampleLines } from '../../../test-support/log-samples';
import { createFakeClock } from '../../../platform/clock';
import { EventBus } from '../../../platform/events';
import { createUserLogSource } from '../../../platform/game-logs';
import { createCapturedLogger } from '../../../platform/logger/capture';
import { type GameRun, type UserLogRead, type UserLogSource } from './ports';
import { createPlayersService, LOG_GRACE_MS, STALE_AFTER_MS, type PlayersService } from './service';

const STARTED = new Date('2026-12-05T20:25:47.000Z');
const NOW = new Date('2026-12-05T20:30:00.000Z');
const KEY_1 = '76561190000000001';
const KEY_2 = '76561190000000002';

const stamp = (time: string) => `[05-12-26 ${time}]`;
const join = (key: string, name: string, time: string) =>
  `${stamp(time)} ${key} "${name}" fully connected (1,2,0).\n`;
const leave = (key: string, name: string, time: string) =>
  `${stamp(time)} ${key} "${name}" disconnected player (1,2,0).\n`;

const read = (
  text: string,
  extra: Partial<Extract<UserLogRead, { kind: 'read' }>> = {},
): UserLogRead => ({
  kind: 'read',
  restarted: false,
  text,
  more: false,
  ...extra,
});

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function createRig(
  initial: GameRun = { kind: 'running', startedAt: STARTED, loading: false, ready: false },
) {
  const clock = createFakeClock(NOW);
  const events = new EventBus();
  const published: DzEvent[] = [];
  events.subscribe((event) => published.push(event));
  const captured = createCapturedLogger({ env: 'test', logLevel: 'debug' });
  const state: {
    run: GameRun;
    reads: (UserLogRead | Error)[];
    forgotten: number;
    readCount: number;
  } = {
    run: initial,
    reads: [],
    forgotten: 0,
    readCount: 0,
  };
  const source: UserLogSource = {
    read: () => {
      state.readCount += 1;
      const next = state.reads.shift() ?? read('');
      if (next instanceof Error) return Promise.reject(next);
      return Promise.resolve(next);
    },
    forget: () => {
      state.forgotten += 1;
    },
  };
  const players: PlayersService = createPlayersService({
    source,
    run: { current: () => state.run },
    clock,
    events,
    logger: captured.logger,
    repeat: () => () => undefined,
  });
  cleanups.push(() => {
    players.stop();
  });
  const names = (value: OnlinePlayers) =>
    value.certainty === 'known' ? value.players.map((player) => player.name) : null;
  return {
    clock,
    state,
    players,
    published,
    captured,
    names,
    playerEvents: () => published.filter((event) => event.type === 'players'),
  };
}

describe('what the container says', () => {
  it('says nobody is there, with certainty, when the container is stopped', async () => {
    const rig = createRig({ kind: 'stopped' });

    expect(await rig.players.refresh()).toEqual({
      certainty: 'known',
      players: [],
      emptySince: null,
      checkedAt: NOW.toISOString(),
    });
    expect(rig.state.readCount).toBe(0);
  });

  it('says it does not know when the state of the server is not known', async () => {
    const rig = createRig({ kind: 'unknown' });

    expect(await rig.players.refresh()).toEqual({
      certainty: 'unknown',
      reason: 'SERVER_STATE_UNKNOWN',
      checkedAt: NOW.toISOString(),
    });
  });

  it('says nobody is there while the game loads, without looking at the file', async () => {
    const rig = createRig({ kind: 'running', startedAt: STARTED, loading: true, ready: false });

    const result = await rig.players.refresh();

    expect(result).toMatchObject({
      certainty: 'known',
      players: [],
      emptySince: STARTED.toISOString(),
    });
    expect(rig.state.readCount).toBe(0);
  });
});

describe('reading the file', () => {
  it('shows who joined and drops who left, with emptySince at the leave', async () => {
    const rig = createRig();
    rig.state.reads.push(
      read(join(KEY_1, 'Jogador1', '20:26:10.000') + join(KEY_2, 'Jogador2', '20:26:20.000')),
    );

    const first = await rig.players.refresh();

    expect(first).toMatchObject({ certainty: 'known', emptySince: null });
    expect(rig.names(first)).toEqual(['Jogador1', 'Jogador2']);
    expect(first.certainty === 'known' && first.players[0]?.since).toBe('2026-12-05T20:26:10.000Z');

    rig.state.reads.push(
      read(leave(KEY_1, 'Jogador1', '20:27:00.000') + leave(KEY_2, 'Jogador2', '20:28:00.000')),
    );
    const second = await rig.players.refresh();

    expect(second).toMatchObject({
      certainty: 'known',
      players: [],
      emptySince: '2026-12-05T20:28:00.000Z',
    });
  });

  it('counts the empty time from the start of the run when nobody ever came in', async () => {
    const rig = createRig();

    expect(await rig.players.refresh()).toMatchObject({
      players: [],
      emptySince: STARTED.toISOString(),
    });
  });

  it('puts the names in the order of the language', async () => {
    const rig = createRig();
    rig.state.reads.push(
      read(
        join('1', 'Bruno', '20:26:10.000') +
          join('2', 'Álvaro', '20:26:11.000') +
          join('3', 'alice', '20:26:12.000'),
      ),
    );

    expect(rig.names(await rig.players.refresh())).toEqual(['alice', 'Álvaro', 'Bruno']);
  });

  it('shows twice two players with the same name and different keys', async () => {
    const rig = createRig();
    rig.state.reads.push(
      read(join('1', 'Jogador1', '20:26:10.000') + join('2', 'Jogador1', '20:26:11.000')),
    );

    expect(rig.names(await rig.players.refresh())).toEqual(['Jogador1', 'Jogador1']);
  });

  it('keeps reading while the source says there is more', async () => {
    const rig = createRig();
    rig.state.reads.push(
      read(join('1', 'Jogador1', '20:26:10.000'), { more: true }),
      read(join('2', 'Jogador2', '20:26:20.000')),
    );

    expect(rig.names(await rig.players.refresh())).toEqual(['Jogador1', 'Jogador2']);
  });

  it('forgets the list when the source started over', async () => {
    const rig = createRig();
    rig.state.reads.push(read(join('1', 'Jogador1', '20:26:10.000')));
    await rig.players.refresh();

    rig.state.reads.push(read('', { restarted: true }));

    expect(await rig.players.refresh()).toMatchObject({
      players: [],
      emptySince: STARTED.toISOString(),
    });
  });

  it('drops the list of the run that ended when the container starts again', async () => {
    const rig = createRig();
    rig.state.reads.push(read(join('1', 'Jogador1', '20:26:10.000')));
    await rig.players.refresh();
    const newStart = new Date('2026-12-05T20:29:00.000Z');
    rig.state.run = { kind: 'running', startedAt: newStart, loading: false, ready: false };
    const before = rig.state.forgotten;
    // The old file again, with a join that has no leave: that run crashed.
    rig.state.reads.push(read(join('1', 'Jogador1', '20:26:10.000'), { restarted: true }));

    const result = await rig.players.refresh();

    expect(result).toMatchObject({ players: [], emptySince: newStart.toISOString() });
    expect(rig.state.forgotten).toBeGreaterThan(before);
  });
});

describe('a file that is not there, or cannot be read', () => {
  it('shows an empty list before two minutes and says it was not found after', async () => {
    const startedAt = new Date(NOW.getTime() - 30_000);
    const rig = createRig({ kind: 'running', startedAt, loading: false, ready: false });
    rig.state.reads.push({ kind: 'missing' }, { kind: 'missing' });

    expect(await rig.players.refresh()).toMatchObject({ certainty: 'known', players: [] });

    rig.clock.set(new Date(startedAt.getTime() + LOG_GRACE_MS + 1_000));
    expect(await rig.players.refresh()).toMatchObject({
      certainty: 'unknown',
      reason: 'LOG_NOT_FOUND',
    });
  });

  it('says nobody is there, with no file, when the game said it is ready', async () => {
    const startedAt = new Date(NOW.getTime() - 3 * 60 * 60_000);
    const rig = createRig({ kind: 'running', startedAt, loading: false, ready: true });
    rig.state.reads.push({ kind: 'missing' });

    expect(await rig.players.refresh()).toEqual({
      certainty: 'known',
      players: [],
      emptySince: startedAt.toISOString(),
      checkedAt: NOW.toISOString(),
    });
  });

  it('stays in doubt about a missing file when the game did not say it is ready', async () => {
    const startedAt = new Date(NOW.getTime() - 3 * 60 * 60_000);
    const rig = createRig({ kind: 'running', startedAt, loading: false, ready: false });
    rig.state.reads.push({ kind: 'missing' });

    expect(await rig.players.refresh()).toMatchObject({
      certainty: 'unknown',
      reason: 'LOG_NOT_FOUND',
    });
  });

  it('stays in doubt about a file that is there and cannot be read, even when ready', async () => {
    const rig = createRig({ kind: 'running', startedAt: STARTED, loading: false, ready: true });
    rig.state.reads.push({ kind: 'unreadable' });

    expect(await rig.players.refresh()).toMatchObject({
      certainty: 'unknown',
      reason: 'LOG_UNREADABLE',
    });
  });

  it('shows the players of a file that appeared after an empty ready game', async () => {
    const rig = createRig({ kind: 'running', startedAt: STARTED, loading: false, ready: true });
    rig.state.reads.push({ kind: 'missing' }, read(join('1', 'Jogador1', '20:26:10.000')));

    expect(await rig.players.refresh()).toMatchObject({ certainty: 'known', players: [] });
    expect(rig.names(await rig.players.refresh())).toEqual(['Jogador1']);
  });

  it('says it cannot read, never an empty list, and tries again from the start', async () => {
    const rig = createRig();
    rig.state.reads.push({ kind: 'unreadable' }, read(join('1', 'Jogador1', '20:26:10.000')));

    expect(await rig.players.refresh()).toMatchObject({
      certainty: 'unknown',
      reason: 'LOG_UNREADABLE',
    });
    expect(rig.names(await rig.players.refresh())).toEqual(['Jogador1']);
  });

  it('doubts a list that nothing confirmed for 15 s', async () => {
    const rig = createRig();
    rig.state.reads.push(read(join('1', 'Jogador1', '20:26:10.000')));
    await rig.players.refresh();

    rig.state.reads.push(new Error('boom'));
    rig.clock.advance(STALE_AFTER_MS - 1_000);
    expect(rig.names(await rig.players.refresh())).toEqual(['Jogador1']);

    rig.state.reads.push(new Error('boom'));
    rig.clock.advance(2_000);
    expect(await rig.players.refresh()).toMatchObject({ certainty: 'unknown', reason: 'STALE' });
    expect(rig.players.current()).toMatchObject({ certainty: 'unknown', reason: 'STALE' });
  });

  it('says STALE from current() when no reading happens for 15 s', async () => {
    const rig = createRig();
    await rig.players.refresh();

    rig.clock.advance(STALE_AFTER_MS + 1_000);

    expect(rig.players.current()).toMatchObject({ certainty: 'unknown', reason: 'STALE' });
  });
});

describe('the players event', () => {
  it('is published only when the result changes', async () => {
    const rig = createRig();
    rig.state.reads.push(read(join('1', 'Jogador1', '20:26:10.000')));

    await rig.players.refresh();
    rig.clock.advance(5_000);
    await rig.players.refresh();
    rig.clock.advance(5_000);
    await rig.players.refresh();

    expect(rig.playerEvents()).toHaveLength(1);
    rig.state.reads.push(read(leave('1', 'Jogador1', '20:27:00.000')));
    await rig.players.refresh();
    expect(rig.playerEvents()).toHaveLength(2);
  });

  it('is published when the certainty changes', async () => {
    const rig = createRig();
    await rig.players.refresh();

    rig.state.run = { kind: 'unknown' };
    await rig.players.refresh();

    expect(rig.playerEvents().map((event) => event.data)).toMatchObject([
      { certainty: 'known' },
      { certainty: 'unknown', reason: 'SERVER_STATE_UNKNOWN' },
    ]);
  });

  it('gives one reading to two callers that ask together', async () => {
    const rig = createRig();

    await Promise.all([rig.players.refresh(), rig.players.refresh()]);

    expect(rig.state.readCount).toBe(1);
  });
});

describe('what goes to the log', () => {
  it('keeps names and SteamIDs out of it, even when lines cannot be read', async () => {
    const rig = createRig();
    rig.state.reads.push(
      read(`${stamp('20:26:10.000')} ${KEY_1} "Jogador1" disconnected player.\n`),
      new Error(`could not read the file of ${KEY_2}`),
    );

    await rig.players.refresh();
    await rig.players.refresh();

    expect(rig.captured.text()).toContain('lines of the players log could not be read');
    expect(rig.captured.text()).not.toContain('Jogador1');
    expect(rig.captured.text()).not.toContain(KEY_1);
  });
});

describe('with a real folder', () => {
  function createDiskRig() {
    const dir = mkdtempSync(path.join(tmpdir(), 'dz-players-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const clock = createFakeClock(new Date('2026-12-05T20:40:00.000Z'));
    const captured = createCapturedLogger({ env: 'test', logLevel: 'debug' });
    const events = new EventBus();
    const players = createPlayersService({
      source: createUserLogSource({ dir }),
      run: {
        current: () => ({ kind: 'running', startedAt: STARTED, loading: false, ready: false }),
      },
      clock,
      events,
      logger: captured.logger,
      repeat: () => () => undefined,
    });
    return { dir, players, captured };
  }

  const sample = () => readSampleLines('players', '2026-12-05_20-26_user.txt');

  it('follows a file that grows between two readings', async () => {
    const { dir, players, captured } = createDiskRig();
    const file = path.join(dir, '2026-12-05_20-26_user.txt');
    writeFileSync(file, `${sample().slice(0, 6).join('\n')}\n`);

    const first = await players.refresh();
    expect(first.certainty === 'known' && first.players.map((player) => player.name)).toEqual([
      'Jogador1',
    ]);

    appendFileSync(file, `${sample().slice(6, 9).join('\n')}\n${sample()[9]?.slice(0, 20) ?? ''}`);
    const second = await players.refresh();
    expect(second).toMatchObject({ certainty: 'known', players: [] });

    appendFileSync(file, `${sample()[9]?.slice(20) ?? ''}\n${sample().slice(10, 16).join('\n')}\n`);
    const third = await players.refresh();
    expect(third.certainty === 'known' && third.players.map((player) => player.name)).toEqual([
      'Jogador2',
    ]);
    expect(captured.text()).not.toContain('Jogador');
  });

  it('follows the file that replaces another', async () => {
    const { dir, players } = createDiskRig();
    const older = path.join(dir, '2026-12-05_20-26_user.txt');
    writeFileSync(older, `${sample().slice(0, 6).join('\n')}\n`);
    utimesSync(older, new Date(1_000), new Date(1_000));
    await players.refresh();

    const newer = path.join(dir, '2026-12-06_10-00_user.txt');
    writeFileSync(newer, join(KEY_2, 'Jogador2', '20:35:00.000'));
    utimesSync(newer, new Date(9_000), new Date(9_000));
    const result = await players.refresh();

    expect(result.certainty === 'known' && result.players.map((player) => player.name)).toEqual([
      'Jogador2',
    ]);
  });
});
