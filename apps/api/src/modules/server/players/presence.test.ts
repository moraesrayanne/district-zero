import { afterEach, describe, expect, it } from 'vitest';
import { createFakeClock } from '../../../platform/clock';
import { EventBus } from '../../../platform/events';
import { createCapturedLogger } from '../../../platform/logger/capture';
import {
  type GameRun,
  type PresenceEvent,
  type PresenceSink,
  type UserLogRead,
  type UserLogSource,
} from './ports';
import { createPlayersService, type PlayersService } from './service';

const STARTED = new Date('2026-12-05T20:25:47.000Z');
const NOW = new Date('2026-12-05T20:30:00.000Z');
const KEY_1 = '76561190000000001';
const KEY_2 = '76561190000000002';

const stamp = (time: string) => `[05-12-26 ${time}]`;
const join = (key: string, name: string, time: string) =>
  `${stamp(time)} ${key} "${name}" fully connected (1,2,0).\n`;
const leave = (key: string, name: string, time: string) =>
  `${stamp(time)} ${key} "${name}" disconnected player (1,2,0).\n`;
const read = (text: string): UserLogRead => ({ kind: 'read', restarted: false, text, more: false });

const players: PlayersService[] = [];
afterEach(() => {
  for (const service of players.splice(0)) service.stop();
});

function createRig(options: { failing?: boolean } = {}) {
  const clock = createFakeClock(NOW);
  const captured = createCapturedLogger({ env: 'test', logLevel: 'debug' });
  const state: { run: GameRun; reads: UserLogRead[]; forgotten: number } = {
    run: { kind: 'running', startedAt: STARTED, loading: false, ready: false },
    reads: [],
    forgotten: 0,
  };
  const recorded: PresenceEvent[] = [];
  const ended: Date[] = [];
  const sink: PresenceSink = {
    record: (event) => {
      if (options.failing) return Promise.reject(new Error('database is locked'));
      recorded.push(event);
      return Promise.resolve();
    },
    endOpenVisits: (at) => {
      ended.push(at);
      return Promise.resolve();
    },
  };
  const source: UserLogSource = {
    read: () => Promise.resolve(state.reads.shift() ?? read('')),
    forget: () => {
      state.forgotten += 1;
    },
  };
  const service = createPlayersService({
    source,
    run: { current: () => state.run },
    clock,
    events: new EventBus(),
    logger: captured.logger,
    presence: sink,
    repeat: () => () => undefined,
  });
  players.push(service);
  return { service, state, recorded, ended, captured };
}

describe('what the history hears', () => {
  it('gets each join and leave with the time of the log, in the order of the file', async () => {
    const rig = createRig();
    rig.state.reads.push(
      read(
        join(KEY_1, 'Jogador1', '20:26:10.000') +
          join(KEY_2, 'Jogador2', '20:26:20.000') +
          leave(KEY_1, 'Jogador1', '20:27:00.000'),
      ),
    );

    await rig.service.refresh();

    expect(rig.recorded).toEqual([
      { kind: 'joined', name: 'Jogador1', at: new Date('2026-12-05T20:26:10.000Z') },
      { kind: 'joined', name: 'Jogador2', at: new Date('2026-12-05T20:26:20.000Z') },
      { kind: 'left', name: 'Jogador1', at: new Date('2026-12-05T20:27:00.000Z') },
    ]);
  });

  it('hears a player who joined and left between two readings', async () => {
    const rig = createRig();
    rig.state.reads.push(read(''));
    await rig.service.refresh();
    rig.state.reads.push(
      read(join(KEY_1, 'Jogador1', '20:28:10.000') + leave(KEY_1, 'Jogador1', '20:28:40.000')),
    );

    const online = await rig.service.refresh();

    expect(online).toMatchObject({ certainty: 'known', players: [] });
    expect(rig.recorded.map((event) => event.kind)).toEqual(['joined', 'left']);
  });

  it('never gets the SteamID of the line, only the name, the kind and the time', async () => {
    const rig = createRig();
    rig.state.reads.push(
      read(join(KEY_1, 'Jogador1', '20:26:10.000') + leave(KEY_1, 'Jogador1', '20:27:00.000')),
    );

    await rig.service.refresh();

    expect(rig.recorded.length).toBeGreaterThan(0);
    for (const event of rig.recorded) {
      expect(Object.keys(event).sort()).toEqual(['at', 'kind', 'name']);
    }
    expect(JSON.stringify(rig.recorded)).not.toContain(KEY_1);
  });

  it('does not hear what the file says from before this run', async () => {
    const rig = createRig();
    rig.state.reads.push(read(join(KEY_1, 'Jogador1', '20:20:00.000')));

    await rig.service.refresh();

    expect(rig.recorded).toEqual([]);
  });
});

describe('the end of the visits that the log did not close', () => {
  it('tells the history when the run starts, with the start of the run as the time', async () => {
    const rig = createRig();

    await rig.service.refresh();
    await rig.service.refresh();

    expect(rig.ended).toEqual([STARTED]);
  });

  it('tells it again when the container starts over', async () => {
    const rig = createRig();
    await rig.service.refresh();
    const newStart = new Date('2026-12-05T20:29:00.000Z');
    rig.state.run = { kind: 'running', startedAt: newStart, loading: true, ready: false };

    await rig.service.refresh();

    expect(rig.ended).toEqual([STARTED, newStart]);
  });

  it('tells it once, at the moment it notices, when the container is stopped', async () => {
    const rig = createRig();
    rig.state.run = { kind: 'stopped' };

    await rig.service.refresh();
    await rig.service.refresh();

    expect(rig.ended).toEqual([NOW]);
  });

  it('tells it again after a run in between, so the next stop closes the new visits too', async () => {
    const rig = createRig();
    rig.state.run = { kind: 'stopped' };
    await rig.service.refresh();
    rig.state.run = { kind: 'running', startedAt: STARTED, loading: false, ready: false };
    await rig.service.refresh();
    rig.state.run = { kind: 'stopped' };

    await rig.service.refresh();

    expect(rig.ended).toEqual([NOW, STARTED, NOW]);
  });

  it('does nothing while the state of the server is not known', async () => {
    const rig = createRig();
    rig.state.run = { kind: 'unknown' };

    await rig.service.refresh();

    expect(rig.ended).toEqual([]);
  });
});

describe('when the history fails', () => {
  it('keeps the list of players, logs only the failure and reads the file again from the start', async () => {
    const rig = createRig({ failing: true });
    rig.state.reads.push(read(join(KEY_1, 'Jogador1', '20:26:10.000')));
    const before = rig.state.forgotten;

    const online = await rig.service.refresh();

    expect(online).toMatchObject({ certainty: 'known', players: [{ name: 'Jogador1' }] });
    expect(rig.state.forgotten).toBeGreaterThan(before);
    expect(rig.captured.text()).toContain('could not keep the history of the players');
    expect(rig.captured.text()).not.toContain(KEY_1);
  });

  it('works without a history at all', async () => {
    const service = createPlayersService({
      source: {
        read: () => Promise.resolve(read(join(KEY_1, 'Jogador1', '20:26:10.000'))),
        forget: () => undefined,
      },
      run: {
        current: () => ({ kind: 'running', startedAt: STARTED, loading: false, ready: false }),
      },
      clock: createFakeClock(NOW),
      events: new EventBus(),
      logger: createCapturedLogger({ env: 'test', logLevel: 'debug' }).logger,
      repeat: () => () => undefined,
    });
    players.push(service);

    expect(await service.refresh()).toMatchObject({ players: [{ name: 'Jogador1' }] });
  });
});
