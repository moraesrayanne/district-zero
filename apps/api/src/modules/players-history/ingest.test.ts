import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFakeClock } from '../../platform/clock';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { EventBus } from '../../platform/events';
import { createCapturedLogger } from '../../platform/logger/capture';
import { createSettingsRepository } from '../auto-shutdown';
import {
  createPlayersService,
  type GameRun,
  type PlayersService,
  type UserLogRead,
  type UserLogSource,
} from '../server';
import { createIngestFrom } from './ingest-from';
import { createPlayerHistory } from './index';
import { playerSessions } from './schema';

const ACTIVATION = new Date('2026-12-05T20:00:00.000Z');
const STARTED = new Date('2026-12-05T20:25:47.000Z');
const NOW = new Date('2026-12-05T21:30:00.000Z');
const KEY_1 = '76561190000000001';
const KEY_2 = '76561190000000002';

const stamp = (time: string) => `[05-12-26 ${time}]`;
const join = (key: string, name: string, time: string) =>
  `${stamp(time)} ${key} "${name}" fully connected (1,2,0).\n`;
const leave = (key: string, name: string, time: string) =>
  `${stamp(time)} ${key} "${name}" disconnected player (1,2,0).\n`;
const read = (text: string): UserLogRead => ({ kind: 'read', restarted: false, text, more: false });
const iso = (time: string) => new Date(`2026-12-05T${time}.000Z`);

let database: TestDatabase;
const started: PlayersService[] = [];

beforeEach(() => {
  database = createTestDatabase();
});

afterEach(() => {
  for (const service of started.splice(0)) service.stop();
  database.cleanup();
});

// The API as the composition root builds it, with a file we write by hand: `boot()` is a restart,
// which builds the service again over the same database and the same file.
function createRig() {
  const clock = createFakeClock(ACTIVATION);
  const state: { run: GameRun; file: string } = {
    run: { kind: 'running', startedAt: STARTED, loading: false, ready: false },
    file: '',
  };
  const logger = createCapturedLogger({ env: 'test', logLevel: 'debug' }).logger;
  const rows = () =>
    database.db
      .select({
        name: playerSessions.name,
        joinedAt: playerSessions.joinedAt,
        leftAt: playerSessions.leftAt,
      })
      .from(playerSessions)
      .orderBy(playerSessions.joinedAt, playerSessions.name);

  function boot() {
    // The source of a new process starts from the top of the file.
    let sent = false;
    const source: UserLogSource = {
      read: () => {
        if (sent) return Promise.resolve(read(''));
        sent = true;
        return Promise.resolve(read(state.file));
      },
      forget: () => {
        sent = false;
      },
    };
    const history = createPlayerHistory(database.db, {
      ingestFrom: createIngestFrom({ store: createSettingsRepository(database.db), clock }),
      logger,
    });
    const service = createPlayersService({
      source,
      run: { current: () => state.run },
      clock,
      events: new EventBus(),
      logger,
      presence: history,
      repeat: () => () => undefined,
    });
    started.push(service);
    return {
      // A reading that finds more text in the file.
      readMore(text: string) {
        state.file += text;
        sent = false;
        return service.refresh();
      },
      refresh: () => service.refresh(),
    };
  }

  return { clock, state, boot, rows };
}

describe('the history from the log', () => {
  it('has the visit of a player who joined and left between two readings', async () => {
    const rig = createRig();
    rig.clock.set(ACTIVATION);
    const api = rig.boot();
    await api.refresh();

    await api.readMore(
      join(KEY_1, 'Jogador1', '20:28:10.000') + leave(KEY_1, 'Jogador1', '20:28:40.000'),
    );

    expect(await rig.rows()).toEqual([
      { name: 'Jogador1', joinedAt: iso('20:28:10'), leftAt: iso('20:28:40') },
    ]);
  });

  it('has an open visit for who is online now', async () => {
    const rig = createRig();
    const api = rig.boot();

    await api.readMore(
      join(KEY_1, 'Jogador1', '20:26:10.000') + join(KEY_2, 'Jogador2', '20:27:00.000'),
    );

    expect(await rig.rows()).toEqual([
      { name: 'Jogador1', joinedAt: iso('20:26:10'), leftAt: null },
      { name: 'Jogador2', joinedAt: iso('20:27:00'), leftAt: null },
    ]);
  });

  it('has no repeated row when the API restarts and reads the file from the top', async () => {
    const rig = createRig();
    const first = rig.boot();
    await first.readMore(
      join(KEY_1, 'Jogador1', '20:26:10.000') +
        leave(KEY_1, 'Jogador1', '20:27:00.000') +
        join(KEY_1, 'Jogador1', '20:28:00.000'),
    );
    const before = await rig.rows();

    const second = rig.boot();
    await second.refresh();
    const third = rig.boot();
    await third.refresh();

    expect(await rig.rows()).toEqual(before);
    expect(before).toEqual([
      { name: 'Jogador1', joinedAt: iso('20:26:10'), leftAt: iso('20:27:00') },
      { name: 'Jogador1', joinedAt: iso('20:28:00'), leftAt: null },
    ]);
  });

  it('closes the visits of a run that crashed, when the next run starts', async () => {
    const rig = createRig();
    const api = rig.boot();
    await api.readMore(join(KEY_1, 'Jogador1', '20:26:10.000'));
    const newStart = iso('20:40:00');
    rig.state.run = { kind: 'running', startedAt: newStart, loading: false, ready: false };

    await api.refresh();

    expect(await rig.rows()).toEqual([
      { name: 'Jogador1', joinedAt: iso('20:26:10'), leftAt: newStart },
    ]);
  });

  it('keeps a visit of the new run open when the API restarts in the middle of it', async () => {
    const rig = createRig();
    const api = rig.boot();
    await api.readMore(join(KEY_1, 'Jogador1', '20:26:10.000'));

    await rig.boot().refresh();

    expect((await rig.rows())[0]?.leftAt).toBeNull();
  });

  it('closes the open visits when the container is found stopped', async () => {
    const rig = createRig();
    const api = rig.boot();
    await api.readMore(join(KEY_1, 'Jogador1', '20:26:10.000'));
    rig.clock.set(NOW);
    rig.state.run = { kind: 'stopped' };

    await api.refresh();

    expect(await rig.rows()).toEqual([
      { name: 'Jogador1', joinedAt: iso('20:26:10'), leftAt: NOW },
    ]);
  });

  it('never imports the past: what the file says from before the activation is left out', async () => {
    const rig = createRig();
    rig.clock.set(new Date('2026-12-05T20:30:00.000Z'));
    const api = rig.boot();

    await api.readMore(
      join(KEY_1, 'Jogador1', '20:26:10.000') +
        leave(KEY_1, 'Jogador1', '20:31:00.000') +
        join(KEY_2, 'Jogador2', '20:32:00.000'),
    );

    expect(await rig.rows()).toEqual([
      { name: 'Jogador2', joinedAt: iso('20:32:00'), leftAt: null },
    ]);
  });

  it('stores no SteamID anywhere in the database', async () => {
    const rig = createRig();
    const api = rig.boot();
    await api.readMore(
      join(KEY_1, 'Jogador1', '20:26:10.000') + leave(KEY_1, 'Jogador1', '20:27:00.000'),
    );

    const everything = JSON.stringify(
      database.client.prepare('SELECT * FROM player_sessions').all(),
    );

    expect(everything).not.toContain(KEY_1);
    expect(everything).not.toMatch(/\d{15,}/);
  });
});
