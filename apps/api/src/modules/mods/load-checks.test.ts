import { type DzEvent } from '@dz/shared/events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type LogMarker } from '../../core/log-markers';
import { createFakeClock } from '../../platform/clock';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { EventBus } from '../../platform/events';
import { createModLoadChecks, judgeLoads, statusOfItem } from './load-checks';
import { createModLoadRepository } from './load-repository';
import { type GameRunView, type StartupWatch } from './ports';

const PREFIX = String.fromCharCode(92);
const START = new Date('2026-12-09T12:00:00.000Z');
const NEXT_START = new Date('2026-12-09T15:00:00.000Z');

describe('judgeLoads', () => {
  const loaded = new Set(['a']);

  it('says loaded for what the log showed and not_loaded for the rest when the log was complete', () => {
    expect(judgeLoads({ expected: ['a', 'b'], loaded, complete: true })).toEqual([
      { modId: 'a', status: 'loaded' },
      { modId: 'b', status: 'not_loaded' },
    ]);
  });

  it('never says not_loaded when the log was not followed from the start', () => {
    expect(judgeLoads({ expected: ['a', 'b'], loaded, complete: false })).toEqual([
      { modId: 'a', status: 'loaded' },
      { modId: 'b', status: 'unchecked' },
    ]);
  });

  it('keeps the order and drops the repetitions', () => {
    expect(
      judgeLoads({ expected: ['b', 'a', 'b'], loaded: new Set(), complete: true }).map(
        (item) => item.modId,
      ),
    ).toEqual(['b', 'a']);
  });
});

describe('statusOfItem', () => {
  const known = new Map([
    ['a', 'loaded' as const],
    ['b', 'not_loaded' as const],
    ['c', 'unchecked' as const],
  ]);

  it.each([
    [['a'], 'loaded'],
    [['a', 'b'], 'not_loaded'],
    [['a', 'c'], 'unchecked'],
    [['a', 'unknown'], 'unchecked'],
    [[], 'unchecked'],
  ] as const)('%j is %s', (modIds, expected) => {
    expect(statusOfItem(modIds, known)).toBe(expected);
  });
});

// The supervisor as the check sees it: the run of the container and the markers of the log.
function createWatch() {
  let run: GameRunView = { kind: 'unknown' };
  const listeners = new Set<(marker: LogMarker) => void>();
  const watch: StartupWatch = {
    gameRun: () => run,
    onMarker: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    watch,
    set: (next: GameRunView) => {
      run = next;
    },
    marker: (marker: LogMarker) => {
      for (const listener of listeners) listener(marker);
    },
  };
}
const loading = (startedAt = START): GameRunView => ({
  kind: 'running',
  startedAt,
  loading: true,
  ready: false,
});
const ready = (startedAt = START): GameRunView => ({
  kind: 'running',
  startedAt,
  loading: false,
  ready: true,
});
const loadedMod = (modId: string): LogMarker => ({ kind: 'mod.loaded', modId });

let database: TestDatabase;
beforeEach(() => {
  database = createTestDatabase();
});
afterEach(() => database.cleanup());

function setup(options: { mods?: string[]; installed?: string[] } = {}) {
  const { mods = ['modA', 'modB'], installed = [] } = options;
  const world = createWatch();
  const events = new EventBus();
  const published: DzEvent[] = [];
  events.subscribe((event) => published.push(event));
  const recorded: unknown[] = [];
  const sinceSeen: Date[] = [];
  const build = () =>
    createModLoadChecks({
      watch: world.watch,
      events,
      ini: {
        read: () =>
          Promise.resolve(
            `Password=x\nMods=${mods.map((id) => PREFIX + id).join(';')}\nWorkshopItems=\nMap=\n`,
          ),
      },
      changes: {
        installedModIdsSince: (since) => {
          sinceSeen.push(since);
          return Promise.resolve(installed);
        },
      },
      repository: createModLoadRepository(database.db),
      activity: {
        record: (input) => {
          recorded.push(input);
          return Promise.resolve();
        },
      },
      clock: createFakeClock(new Date('2026-12-09T12:05:00.000Z')),
      logger: { warn: vi.fn(), error: vi.fn() },
    });
  const checks = build();
  const tick = () => events.publish({ type: 'server.state', data: {} as never });
  return { world, events, published, recorded, sinceSeen, checks, build, tick };
}

const statusOf = (checks: ReturnType<typeof createModLoadChecks>, ...modIds: string[]) =>
  checks.results.statusOf({ workshopId: '1', modIds });

describe('the check after a start', () => {
  it('marks each active Mod ID as loaded or not loaded, and says it on the stream', async () => {
    const { world, checks, tick, published } = setup();
    await checks.start();

    world.set(loading());
    tick();
    world.marker(loadedMod('modA'));
    world.set(ready());
    tick();
    await checks.idle();

    expect(statusOf(checks, 'modA')).toBe('loaded');
    expect(statusOf(checks, 'modB')).toBe('not_loaded');
    expect(published.filter((event) => event.type === 'mods.status')).toEqual([
      { type: 'mods.status', data: { checkedAt: '2026-12-09T12:05:00.000Z', newlyFailed: [] } },
    ]);
  });

  it('registers a run even when the first thing it sees is a marker', async () => {
    const { world, checks, tick } = setup();
    await checks.start();

    world.set(loading());
    world.marker(loadedMod('modA'));
    world.marker(loadedMod('modB'));
    world.set(ready());
    tick();
    await checks.idle();

    expect(statusOf(checks, 'modA', 'modB')).toBe('loaded');
  });

  it('records the system in the Activity for a new mod that did not load, and only for it', async () => {
    const { world, checks, tick, recorded, published } = setup({ installed: ['modB'] });
    await checks.start();

    world.set(loading());
    tick();
    world.marker(loadedMod('modA'));
    world.set(ready());
    tick();
    await checks.idle();

    expect(recorded).toEqual([
      { actor: 'system', action: 'mod.load_failed', details: { modIds: ['modB'] } },
    ]);
    expect(published.find((event) => event.type === 'mods.status')).toMatchObject({
      data: { newlyFailed: ['modB'] },
    });
  });

  it('does not record anything for an old mod that did not load', async () => {
    const { world, checks, tick, recorded, published } = setup({ installed: [] });
    await checks.start();

    world.set(loading());
    tick();
    world.set(ready());
    tick();
    await checks.idle();

    expect(statusOf(checks, 'modA')).toBe('not_loaded');
    expect(recorded).toEqual([]);
    expect(published.find((event) => event.type === 'mods.status')).toMatchObject({
      data: { newlyFailed: [] },
    });
  });

  it('asks for the installs since the last check, and since the beginning the first time', async () => {
    const { world, checks, tick, sinceSeen } = setup();
    await checks.start();

    world.set(loading());
    tick();
    world.set(ready());
    tick();
    await checks.idle();
    world.set({ kind: 'stopped' });
    tick();
    world.set(loading(NEXT_START));
    tick();
    world.set(ready(NEXT_START));
    tick();
    await checks.idle();

    expect(sinceSeen).toEqual([new Date(0), new Date('2026-12-09T12:05:00.000Z')]);
  });

  it('checks each run once, however many times the state is published', async () => {
    const { world, checks, tick, published } = setup();
    await checks.start();

    world.set(loading());
    tick();
    world.set(ready());
    tick();
    tick();
    tick();
    await checks.idle();

    expect(published.filter((event) => event.type === 'mods.status')).toHaveLength(1);
  });

  it('keeps the last result when the start fails', async () => {
    const { world, checks, tick, published } = setup();
    await checks.start();
    world.set(loading());
    tick();
    world.set(ready());
    tick();
    await checks.idle();
    published.length = 0;

    world.set({ kind: 'stopped' });
    tick();
    world.set(loading(NEXT_START));
    tick();
    world.set({ kind: 'running', startedAt: NEXT_START, loading: false, ready: false });
    tick();
    world.set({ kind: 'stopped' });
    tick();
    await checks.idle();

    expect(statusOf(checks, 'modB')).toBe('not_loaded');
    expect(published.filter((event) => event.type === 'mods.status')).toEqual([]);
  });

  it('forgets the mods that left the file at the next check', async () => {
    const first = setup({ mods: ['modA', 'modB'] });
    await first.checks.start();
    first.world.set(loading());
    first.tick();
    first.world.set(ready());
    first.tick();
    await first.checks.idle();
    first.checks.stop();

    const second = setup({ mods: ['modA'] });
    await second.checks.start();
    second.world.set(loading(NEXT_START));
    second.tick();
    second.world.set(ready(NEXT_START));
    second.tick();
    await second.checks.idle();

    expect(statusOf(second.checks, 'modB')).toBe('unchecked');
  });
});

describe('when the API did not see the start', () => {
  it('marks everything as not known for a start that was loading when the API began', async () => {
    const { world, checks, tick, recorded } = setup({ installed: ['modB'] });
    world.set(loading());
    await checks.start();

    world.marker(loadedMod('modA'));
    world.set(ready());
    tick();
    await checks.idle();

    expect(statusOf(checks, 'modA')).toBe('loaded');
    expect(statusOf(checks, 'modB')).toBe('unchecked');
    expect(recorded).toEqual([]);
  });

  it('leaves the saved result alone when the server was already on when the API began', async () => {
    const first = setup();
    await first.checks.start();
    first.world.set(loading());
    first.tick();
    first.world.set(ready());
    first.tick();
    await first.checks.idle();
    first.checks.stop();

    const second = setup();
    second.world.set(ready());
    await second.checks.start();
    second.tick();
    await second.checks.idle();

    expect(statusOf(second.checks, 'modB')).toBe('not_loaded');
    expect(second.published.filter((event) => event.type === 'mods.status')).toEqual([]);
  });

  it('keeps the result across a restart of the API', async () => {
    const first = setup();
    await first.checks.start();
    first.world.set(loading());
    first.tick();
    first.world.marker(loadedMod('modA'));
    first.world.set(ready());
    first.tick();
    await first.checks.idle();
    first.checks.stop();

    const restarted = first.build();
    await restarted.start();

    expect(statusOf(restarted, 'modA')).toBe('loaded');
    expect(statusOf(restarted, 'modB')).toBe('not_loaded');
  });

  it('does nothing after stop', async () => {
    const { world, checks, tick, published } = setup();
    await checks.start();
    checks.stop();

    world.set(loading());
    tick();
    world.set(ready());
    tick();
    await checks.idle();

    expect(published.filter((event) => event.type === 'mods.status')).toEqual([]);
  });
});
