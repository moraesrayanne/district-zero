import { describe, expect, it, vi } from 'vitest';
import { createFakeClock } from '../../platform/clock';
import { type Repeater } from '../../platform/scheduler';
import {
  createGameUpdateWatcher,
  GAME_UPDATE_INTERVAL_MS,
  GAME_UPDATE_MAX_AGE_MS,
  type InstalledGame,
} from './game-update';
import { type GameBuildSource } from './ports';

const APP_ID = 380870;

function setup(initial: InstalledGame | null = { buildId: '1000001', branch: 'example-branch' }) {
  const clock = createFakeClock(new Date('2026-12-09T12:00:00Z'));
  const state = { installed: initial, answers: [] as (string | null | Error)[] };
  const latestBuildId = vi.fn<GameBuildSource['latestBuildId']>(() => {
    const next = state.answers.shift();
    if (next instanceof Error) return Promise.reject(next);
    return Promise.resolve(next ?? null);
  });
  const source: GameBuildSource = { latestBuildId };
  const warn = vi.fn();
  const stop = vi.fn();
  let tick: (() => Promise<void>) | undefined;
  let interval = 0;
  const repeat: Repeater = (task, ms) => {
    tick = task;
    interval = ms;
    return stop;
  };
  const watcher = createGameUpdateWatcher({
    source,
    appId: APP_ID,
    installed: () => state.installed,
    clock,
    logger: { warn },
    repeat,
  });
  return {
    clock,
    state,
    latestBuildId,
    warn,
    stop,
    watcher,
    tick: () => tick?.(),
    get interval() {
      return interval;
    },
  };
}

describe('the answer of the source', () => {
  it('asks about the branch the game follows and keeps the answer', async () => {
    const test = setup();
    test.state.answers = ['1000002'];

    await test.watcher.check();

    expect(test.latestBuildId).toHaveBeenCalledWith(APP_ID, 'example-branch');
    expect(test.watcher.current()).toEqual({
      branch: 'example-branch',
      installedBuildId: '1000001',
      latestBuildId: '1000002',
    });
  });

  it('asks about the public branch when the game follows no beta', async () => {
    const test = setup({ buildId: '1000001', branch: null });
    test.state.answers = ['1000002'];

    await test.watcher.check();

    expect(test.latestBuildId).toHaveBeenCalledWith(APP_ID, 'public');
    expect(test.watcher.current()?.branch).toBe('public');
  });

  it('does not ask when the installed game is not readable', async () => {
    const test = setup(null);

    await test.watcher.check();

    expect(test.latestBuildId).not.toHaveBeenCalled();
    expect(test.watcher.current()).toBeNull();
  });

  it('follows the installed build without asking again', async () => {
    const test = setup();
    test.state.answers = ['1000002'];
    await test.watcher.check();

    test.state.installed = { buildId: '1000002', branch: 'example-branch' };

    expect(test.watcher.current()).toMatchObject({
      installedBuildId: '1000002',
      latestBuildId: '1000002',
    });
    expect(test.latestBuildId).toHaveBeenCalledTimes(1);
  });

  it('forgets the answer of another branch', async () => {
    const test = setup();
    test.state.answers = ['1000002'];
    await test.watcher.check();

    test.state.installed = { buildId: '1000001', branch: null };

    expect(test.watcher.current()).toBeNull();
  });
});

describe('when it asks', () => {
  it('asks at the start and every 6 hours, never sooner', async () => {
    const test = setup();
    test.state.answers = ['1000002', '1000003'];

    await test.watcher.start();
    await test.watcher.check();

    expect(test.latestBuildId).toHaveBeenCalledTimes(1);
    expect(test.interval).toBe(GAME_UPDATE_INTERVAL_MS);
    expect(GAME_UPDATE_INTERVAL_MS).toBe(6 * 60 * 60 * 1000);

    await test.tick();

    expect(test.latestBuildId).toHaveBeenCalledTimes(2);
    expect(test.watcher.current()?.latestBuildId).toBe('1000003');
  });

  it('does not ask again over a question that has not been answered yet', async () => {
    const test = setup();
    let answer: (value: string) => void = () => undefined;
    test.latestBuildId.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          answer = resolve;
        }),
    );

    const first = test.watcher.check();
    const second = test.watcher.check();
    answer('1000002');
    await Promise.all([first, second]);

    expect(test.latestBuildId).toHaveBeenCalledTimes(1);
  });

  it('stops the timer and forgets the listeners', async () => {
    const test = setup();
    const listener = vi.fn();
    test.watcher.onChange(listener);
    await test.watcher.start();

    test.watcher.stop();
    test.state.answers = ['1000002'];
    await test.watcher.check();

    expect(test.stop).toHaveBeenCalled();
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('what it tells', () => {
  it('tells the listeners when the answer changes, and only then', async () => {
    const test = setup();
    const listener = vi.fn();
    test.watcher.onChange(listener);
    test.state.answers = ['1000002', '1000002', '1000003'];

    await test.watcher.check();
    await test.watcher.check();
    await test.watcher.check();

    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('stops listening for whoever unsubscribed', async () => {
    const test = setup();
    const listener = vi.fn();
    test.watcher.onChange(listener)();
    test.state.answers = ['1000002'];

    await test.watcher.check();

    expect(listener).not.toHaveBeenCalled();
  });
});

describe('a source that fails', () => {
  it('stays quiet: one line in the log, no throw, and nothing to show', async () => {
    const test = setup();
    test.state.answers = [new Error('connect ECONNREFUSED api.example.test:443')];

    await expect(test.watcher.check()).resolves.toBeUndefined();

    expect(test.watcher.current()).toBeNull();
    expect(test.warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(test.warn.mock.calls)).not.toContain('example.test');
  });

  it('brings the answer back when a later question works', async () => {
    const test = setup();
    test.state.answers = [new Error('down'), '1000002'];

    await test.watcher.check();
    await test.watcher.check();

    expect(test.watcher.current()?.latestBuildId).toBe('1000002');
  });

  it('keeps the last good answer through a failure, but not past two questions', async () => {
    const test = setup();
    const listener = vi.fn();
    test.watcher.onChange(listener);
    test.state.answers = ['1000002', new Error('down'), new Error('down')];
    await test.watcher.check();

    test.clock.advance(GAME_UPDATE_INTERVAL_MS);
    await test.watcher.check();
    expect(test.watcher.current()?.latestBuildId).toBe('1000002');
    expect(listener).toHaveBeenCalledTimes(1);

    test.clock.advance(GAME_UPDATE_MAX_AGE_MS);
    await test.watcher.check();

    expect(test.watcher.current()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('shows nothing and logs once when the branch is not in the answer', async () => {
    const test = setup();
    test.state.answers = [null];

    await test.watcher.check();

    expect(test.watcher.current()).toBeNull();
    expect(test.warn).toHaveBeenCalledTimes(1);
  });
});
