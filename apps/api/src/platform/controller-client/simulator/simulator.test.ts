import { type LogLine } from '@dz/shared/controller';
import { describe, expect, it } from 'vitest';
import { createFakeClock } from '../../clock';
import { type SimulatorScenario } from '../../config';
import { SCRIPTS } from './scripts';
import { ControllerSimulator, FOLLOW_POLL_MS, STOP_DURATION_MS } from './simulator';

const TAIL = 5000;

function setup(scenario: SimulatorScenario = 'normal', speed = 1) {
  const clock = createFakeClock();
  const sleep = (milliseconds: number) => {
    clock.advance(milliseconds);
    return Promise.resolve();
  };
  const simulator = new ControllerSimulator({ clock, scenario, speed, sleep });
  const texts = async () =>
    (await collect(simulator.logs({ tail: TAIL, follow: false }))).map((entry) => entry.text);
  return { clock, simulator, texts };
}

async function collect(lines: AsyncIterable<LogLine>): Promise<LogLine[]> {
  const result: LogLine[] = [];
  for await (const entry of lines) result.push(entry);
  return result;
}

const lastOffset = (scenario: SimulatorScenario) =>
  Math.max(...SCRIPTS[scenario].lines.map((line) => line.atMs));

const has = (texts: string[], fragment: string) => texts.some((text) => text.includes(fragment));

describe('a container that never ran', () => {
  it('is created, not running, with an empty log and no statistics', async () => {
    const { simulator, texts } = setup();

    await expect(simulator.getState()).resolves.toMatchObject({
      status: 'created',
      running: false,
      startedAt: null,
      finishedAt: null,
      exitCode: 0,
      restartCount: 0,
    });
    await expect(simulator.getStats()).resolves.toBeNull();
    await expect(texts()).resolves.toEqual([]);
  });
});

describe('start, stop and restart', () => {
  it('starts, and starting again changes nothing', async () => {
    const { simulator, clock } = setup();

    await expect(simulator.start()).resolves.toEqual({ changed: true });
    await expect(simulator.start()).resolves.toEqual({ changed: false });

    await expect(simulator.getState()).resolves.toMatchObject({
      status: 'running',
      running: true,
      startedAt: clock.now().toISOString(),
    });
  });

  it('takes a few seconds to stop, and stopping a stopped container changes nothing', async () => {
    const { simulator, clock } = setup();
    await simulator.start();
    const startedAt = clock.now().getTime();

    await expect(simulator.stop()).resolves.toEqual({ changed: true });

    expect(clock.now().getTime() - startedAt).toBe(STOP_DURATION_MS);
    await expect(simulator.getState()).resolves.toMatchObject({
      status: 'exited',
      running: false,
      exitCode: 0,
      finishedAt: clock.now().toISOString(),
    });
    await expect(simulator.stop()).resolves.toEqual({ changed: false });
  });

  it('stops without a container having started', async () => {
    const { simulator } = setup();

    await expect(simulator.stop()).resolves.toEqual({ changed: false });
  });

  it('keeps the container running while the save is in progress', async () => {
    const clock = createFakeClock();
    let finishSave: (() => void) | undefined;
    const simulator = new ControllerSimulator({
      clock,
      sleep: () =>
        new Promise<void>((resolve) => {
          finishSave = resolve;
        }),
    });
    await simulator.start();

    const stopping = simulator.stop();
    await expect(simulator.getState()).resolves.toMatchObject({ running: true });
    const second = simulator.stop();
    finishSave?.();

    await expect(second).resolves.toEqual({ changed: false });
    await expect(stopping).resolves.toEqual({ changed: true });
    await expect(simulator.getState()).resolves.toMatchObject({ running: false });
  });

  it('restarts with a new start time and without counting an automatic restart', async () => {
    const { simulator, clock } = setup();
    await simulator.start();
    const firstStart = (await simulator.getState()).startedAt;
    clock.advance(10_000);

    await expect(simulator.restart()).resolves.toEqual({ changed: true });

    const state = await simulator.getState();
    expect(state.running).toBe(true);
    expect(state.startedAt).not.toBe(firstStart);
    expect(state.restartCount).toBe(0);
  });

  it('starts a stopped container again, keeping the log of the earlier run', async () => {
    const { simulator, clock, texts } = setup();
    await simulator.start();
    clock.advance(5_000);
    await simulator.stop();
    const before = (await texts()).length;

    await simulator.start();

    expect((await texts()).length).toBeGreaterThan(before - 1);
    await expect(simulator.getState()).resolves.toMatchObject({ running: true });
  });
});

describe('scenario normal', () => {
  it('shows the lines as time passes and ends on SERVER STARTED', async () => {
    const { simulator, clock, texts } = setup('normal');
    await simulator.start();

    clock.advance(1);
    const early = await texts();
    expect(early.length).toBeGreaterThan(0);
    expect(has(early, 'SERVER STARTED')).toBe(false);

    clock.advance(lastOffset('normal') - 2);
    expect(has(await texts(), 'SERVER STARTED')).toBe(false);

    clock.advance(1);
    const all = await texts();
    expect(all.at(-1)).toContain('*** SERVER STARTED ****');
    await expect(simulator.getState()).resolves.toMatchObject({ running: true });
  });

  it('gives every line its time, in order', async () => {
    const { simulator, clock } = setup('normal');
    await simulator.start();
    clock.advance(lastOffset('normal'));

    const received = await collect(simulator.logs({ tail: TAIL, follow: false }));

    const times = received.map((entry) => entry.at);
    expect(times).toEqual([...times].sort());
    expect(received[0]?.at).toBe('2026-01-01T12:00:00.000Z');
  });

  it('runs a startup of minutes in seconds at a higher speed', async () => {
    const { simulator, clock, texts } = setup('normal', 10);
    await simulator.start();

    clock.advance(Math.ceil(lastOffset('normal') / 10));

    expect(has(await texts(), 'SERVER STARTED')).toBe(true);
  });
});

describe('other scenarios', () => {
  it('update downloads with progress and then starts', async () => {
    const { simulator, clock, texts } = setup('update');
    await simulator.start();

    clock.advance(20_000);
    const early = await texts();
    expect(has(early, 'Update state (0x61) downloading')).toBe(true);
    expect(has(early, 'SERVER STARTED')).toBe(false);

    clock.advance(lastOffset('update'));
    const all = await texts();
    expect(has(all, "Success! App '380870' fully installed.")).toBe(true);
    expect(all.at(-1)).toContain('SERVER STARTED');
  });

  it('mod_download fetches a Workshop item and then starts', async () => {
    const { simulator, clock, texts } = setup('mod_download');
    await simulator.start();
    clock.advance(lastOffset('mod_download'));

    const all = await texts();

    expect(has(all, 'DownloadPending ID=1000000001')).toBe(true);
    expect(has(all, 'onItemDownloaded itemID=1000000001')).toBe(true);
    expect(all.at(-1)).toContain('SERVER STARTED');
  });

  it('start_fail stops with an error before SERVER STARTED', async () => {
    const { simulator, clock, texts } = setup('start_fail');
    await simulator.start();

    clock.advance(1_000_000);

    const all = await texts();
    expect(has(all, 'SERVER STARTED')).toBe(false);
    expect(has(all, 'Failed to load the world')).toBe(true);
    const errors = await collect(simulator.logs({ tail: TAIL, follow: false }));
    expect(errors.some((entry) => entry.stream === 'stderr')).toBe(true);
    await expect(simulator.getState()).resolves.toMatchObject({
      status: 'exited',
      running: false,
      exitCode: 1,
      restartCount: 0,
    });
  });

  it('start_fail is still running before the failure happens', async () => {
    const { simulator, clock } = setup('start_fail');
    await simulator.start();

    clock.advance(10_000);

    await expect(simulator.getState()).resolves.toMatchObject({ running: true });
  });

  it('hang keeps running while the log stops in the middle of loading', async () => {
    const { simulator, clock, texts } = setup('hang');
    await simulator.start();

    clock.advance(lastOffset('hang'));
    const atStall = await texts();
    clock.advance(3_600_000);

    expect(await texts()).toEqual(atStall);
    expect(has(atStall, 'SERVER STARTED')).toBe(false);
    expect(has(atStall, 'Loading world')).toBe(true);
    await expect(simulator.getState()).resolves.toMatchObject({ running: true });
  });

  it('mod_fail starts, but one mod of the list is never loaded', async () => {
    const { simulator, clock, texts } = setup('mod_fail');
    await simulator.start();
    clock.advance(lastOffset('mod_fail'));

    const all = await texts();

    expect(all.at(-1)).toContain('SERVER STARTED');
    expect(has(all, 'loading SampleMapMod')).toBe(true);
    expect(has(all, 'loading SampleVehicleMod')).toBe(false);
  });

  it('crash stops by itself and the restart policy brings it back', async () => {
    const { simulator, clock, texts } = setup('crash');
    await simulator.start();
    const firstStart = (await simulator.getState()).startedAt;
    const exitAt = clock.now().getTime() + (SCRIPTS.crash.exit?.atMs ?? 0);

    clock.advance(SCRIPTS.crash.exit?.atMs ?? 0);

    const state = await simulator.getState();
    expect(state).toMatchObject({ running: true, status: 'running', restartCount: 1 });
    expect(state.startedAt).not.toBe(firstStart);
    expect(state.startedAt).toBe(new Date(exitAt).toISOString());
    expect(state.finishedAt).toBe(new Date(exitAt).toISOString());
    expect(has(await texts(), 'OutOfMemoryError')).toBe(true);
  });

  it('crash does not crash again after the restart', async () => {
    const { simulator, clock, texts } = setup('crash');
    await simulator.start();

    clock.advance(10_000_000);

    await expect(simulator.getState()).resolves.toMatchObject({ running: true, restartCount: 1 });
    const started = (await texts()).filter((text) => text.includes('SERVER STARTED'));
    expect(started).toHaveLength(2);
  });
});

describe('the restart_loop scenario', () => {
  it('fails the same way on every restart, with the count going up and no SERVER STARTED', async () => {
    const { simulator, clock, texts } = setup('restart_loop');
    await simulator.start();

    clock.advance((SCRIPTS.restart_loop.exit?.atMs ?? 0) * 3);

    await expect(simulator.getState()).resolves.toMatchObject({ running: true, restartCount: 3 });
    const all = await texts();
    expect(all.filter((text) => text.includes('after update job'))).toHaveLength(3);
    expect(has(all, 'SERVER STARTED')).toBe(false);
  });
});

describe('helpers for tests', () => {
  it('externalStart turns the container on without an operation', async () => {
    const { simulator } = setup();

    simulator.externalStart();

    await expect(simulator.getState()).resolves.toMatchObject({ running: true });
    await expect(simulator.start()).resolves.toEqual({ changed: false });
  });

  it('kill stops the game for good, with the code of a killed process', async () => {
    const { simulator, clock } = setup('normal');
    await simulator.start();
    clock.advance(30_000);

    simulator.kill();

    await expect(simulator.getState()).resolves.toMatchObject({
      running: false,
      status: 'exited',
      exitCode: 137,
      restartCount: 0,
    });
  });

  it('kill and externalStart do nothing in the state they do not apply to', async () => {
    const { simulator } = setup();

    simulator.kill();
    simulator.externalStart();
    simulator.externalStart();

    await expect(simulator.getState()).resolves.toMatchObject({ running: true });
  });

  it('setScenario applies to the next start only', async () => {
    const { simulator, clock, texts } = setup('hang');
    await simulator.start();

    simulator.setScenario('normal');
    clock.advance(1_000_000);
    expect(has(await texts(), 'SERVER STARTED')).toBe(false);

    await simulator.stop();
    await simulator.start();
    clock.advance(1_000_000);
    expect(has(await texts(), 'SERVER STARTED')).toBe(true);
  });

  it('reset leaves a stopped container with an empty log', async () => {
    const { simulator, clock, texts } = setup('crash');
    await simulator.start();
    clock.advance(10_000_000);

    simulator.reset();

    await expect(simulator.getState()).resolves.toMatchObject({
      status: 'created',
      running: false,
      startedAt: null,
      finishedAt: null,
      restartCount: 0,
    });
    await expect(texts()).resolves.toEqual([]);
  });
});

describe('statistics', () => {
  it('follow the clock and are null while stopped', async () => {
    const { simulator, clock } = setup();
    await simulator.start();
    clock.advance(10_000);

    const first = await simulator.getStats();
    const again = await simulator.getStats();
    clock.advance(10_000);
    const later = await simulator.getStats();

    expect(first).toEqual(again);
    expect(later?.networkRxBytes).toBeGreaterThan(first?.networkRxBytes ?? Infinity);
    expect(later?.networkTxBytes).toBeGreaterThan(first?.networkTxBytes ?? Infinity);
    expect(Number.isInteger(first?.memoryBytes)).toBe(true);
    await simulator.stop();
    await expect(simulator.getStats()).resolves.toBeNull();
  });

  it('vary over time within what the container could report', async () => {
    const { simulator, clock } = setup();
    await simulator.start();

    const readings = [];
    for (let step = 0; step < 60; step += 1) {
      clock.advance(5_000);
      readings.push(await simulator.getStats());
    }

    const cpu = readings.map((stats) => stats?.cpuPercent ?? -1);
    expect(new Set(cpu).size).toBeGreaterThan(10);
    for (const stats of readings) {
      expect(stats?.cpuPercent).toBeGreaterThanOrEqual(0);
      expect(stats?.cpuPercent).toBeLessThanOrEqual((stats?.onlineCpus ?? 0) * 100);
      expect(stats?.memoryBytes).toBeLessThan(stats?.memoryLimitBytes ?? 0);
    }
    const received = readings.map((stats) => stats?.networkRxBytes ?? 0);
    expect(received).toEqual([...received].sort((a, b) => a - b));
  });
});

describe('logs', () => {
  it('honours tail and since', async () => {
    const { simulator, clock } = setup();
    await simulator.start();
    clock.advance(lastOffset('normal'));
    const all = await collect(simulator.logs({ tail: TAIL, follow: false }));

    const tail = await collect(simulator.logs({ tail: 3, follow: false }));
    const since = await collect(
      simulator.logs({ tail: TAIL, follow: false, since: all.at(-2)?.at ?? '' }),
    );

    expect(tail).toEqual(all.slice(-3));
    expect(since).toEqual(all.slice(-2));
  });

  it('follows until the container stops, then ends without an error', async () => {
    const { simulator } = setup('start_fail');
    await simulator.start();

    const received = await collect(simulator.logs({ tail: 10, follow: true }));

    expect(
      has(
        received.map((entry) => entry.text),
        'The server is shutting down',
      ),
    ).toBe(true);
    await expect(simulator.getState()).resolves.toMatchObject({ running: false });
  });

  it('delivers each line once while following, and the abandoned iterator stops', async () => {
    const { simulator } = setup('normal');
    await simulator.start();
    const received: string[] = [];

    for await (const entry of simulator.logs({ tail: 10, follow: true })) {
      received.push(entry.text);
      if (received.length === 8) break;
    }

    expect(new Set(received).size).toBe(received.length);
    expect(received).toHaveLength(8);
  });

  it('ends a follow when the container is reset', async () => {
    const { simulator, clock } = setup('hang');
    await simulator.start();
    clock.advance(lastOffset('hang'));
    const received: string[] = [];

    for await (const entry of simulator.logs({ tail: 100, follow: true })) {
      received.push(entry.text);
      simulator.reset();
    }

    expect(received.length).toBeGreaterThan(0);
  });

  it('polls at a fixed interval while following', async () => {
    const { simulator, clock } = setup('hang');
    await simulator.start();
    const startedAt = clock.now().getTime();

    const iterator = simulator.logs({ tail: 1, follow: true })[Symbol.asyncIterator]();
    await iterator.next();
    clock.advance(lastOffset('hang'));
    await iterator.next();
    await iterator.return?.();

    expect(clock.now().getTime() - startedAt).toBeGreaterThanOrEqual(FOLLOW_POLL_MS);
  });
});

describe('onStopped', () => {
  it('runs once the game has stopped, with the container already off', async () => {
    const clock = createFakeClock();
    const seen: boolean[] = [];
    const simulator: ControllerSimulator = new ControllerSimulator({
      clock,
      sleep: (milliseconds) => {
        clock.advance(milliseconds);
        return Promise.resolve();
      },
      onStopped: () => {
        void simulator.getState().then((state) => seen.push(state.running));
      },
    });
    await simulator.start();
    await simulator.stop();
    await simulator.stop();

    expect(seen).toEqual([false]);
  });
});
