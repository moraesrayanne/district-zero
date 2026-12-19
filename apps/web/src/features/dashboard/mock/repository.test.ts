import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DashboardSnapshot } from '../types';

import { createSampleSnapshot, samplePending } from './data';
import { createMockRepository, type MockDashboardRepository } from './repository';

const OFF = () =>
  createSampleSnapshot({
    status: 'off',
    startedAt: null,
    players: [],
    pending: samplePending('ray'),
  });

let repo: MockDashboardRepository;
let seen: DashboardSnapshot[];

async function call(promise: Promise<unknown>) {
  await vi.advanceTimersByTimeAsync(100);
  await promise;
}

function last() {
  const snapshot = seen[seen.length - 1];
  if (!snapshot) throw new Error('nothing published');
  return snapshot;
}

beforeEach(() => {
  vi.useFakeTimers();
  repo = createMockRepository(OFF());
  seen = [];
  repo.subscribe((snapshot) => seen.push(snapshot));
});

afterEach(() => {
  repo.dispose();
  vi.useRealTimers();
});

describe('MockDashboardRepository', () => {
  it('answers a read a moment later with the state it has', async () => {
    const promise = repo.getSnapshot();
    await vi.advanceTimersByTimeAsync(100);

    expect(await promise).toMatchObject({ status: 'off' });
  });

  it('walks the start through its steps and ends with the server on', async () => {
    await call(repo.start());
    expect(last()).toMatchObject({ status: 'starting', step: 'init' });

    await vi.advanceTimersByTimeAsync(1600);
    expect(last()).toMatchObject({ status: 'updating', step: 'update' });
    expect(last().stepDurations.init).toBe(12_000);

    await vi.advanceTimersByTimeAsync(2200);
    expect(last()).toMatchObject({ status: 'starting', step: 'loadWorld' });
    expect(last().stepDurations.update).toBe(64_000);

    await vi.advanceTimersByTimeAsync(2600);
    expect(last()).toMatchObject({ status: 'on', step: 'ready', pending: [] });
  });

  it('skips the update step when nothing is new', async () => {
    repo.dispose();
    repo = createMockRepository({ ...OFF(), newVersion: null, modDownloads: 0 });
    seen = [];
    repo.subscribe((snapshot) => seen.push(snapshot));

    await call(repo.start());
    await vi.advanceTimersByTimeAsync(1600);

    expect(last()).toMatchObject({ status: 'starting', step: 'loadWorld' });
  });

  it('stops after a pause and returns to off with the pending changes kept', async () => {
    repo.dispose();
    repo = createMockRepository(createSampleSnapshot());
    seen = [];
    repo.subscribe((snapshot) => seen.push(snapshot));

    await call(repo.stop());
    expect(last()).toMatchObject({ status: 'stopping', stopReason: 'manual' });

    await vi.advanceTimersByTimeAsync(2200);
    expect(last()).toMatchObject({ status: 'off', players: [] });
    expect(last().pending).toHaveLength(1);
  });

  it('restarts through "stopping" straight into a new start', async () => {
    repo.dispose();
    repo = createMockRepository(createSampleSnapshot());
    seen = [];
    repo.subscribe((snapshot) => seen.push(snapshot));

    await call(repo.restart());
    expect(last()).toMatchObject({ status: 'stopping', restarting: true });

    await vi.advanceTimersByTimeAsync(2200);
    expect(last()).toMatchObject({ status: 'starting', step: 'init' });
    expect(seen.some((snapshot) => snapshot.status === 'off')).toBe(false);

    await vi.advanceTimersByTimeAsync(1600 + 2200 + 2600);
    expect(last()).toMatchObject({ status: 'on', pending: [] });
  });

  it('ignores a start while the server is on and a stop while it is off', async () => {
    await call(repo.stop());
    expect(seen).toHaveLength(0);

    repo.load(createSampleSnapshot());
    seen = [];
    await call(repo.start());
    expect(seen).toHaveLength(0);
  });

  it('discards one pending change or all of them', async () => {
    repo.load({ ...OFF(), pending: samplePending('both') });

    await call(repo.discardPending('ray-world'));
    expect(last().pending.map((change) => change.id)).toEqual(['jack-mod']);

    await call(repo.discardAllPending());
    expect(last().pending).toEqual([]);
  });

  it('changes the automatic shutdown', async () => {
    await call(repo.setAutoShutdown({ enabled: false }));
    expect(last().autoShutdown.enabled).toBe(false);

    await call(repo.setAutoShutdown({ minutes: 45 }));
    expect(last().autoShutdown).toMatchObject({ enabled: false, minutes: 45 });
  });

  it('stops telling a listener that unsubscribed', async () => {
    const listener = vi.fn();
    const unsubscribe = repo.subscribe(listener);
    unsubscribe();

    await call(repo.discardAllPending());

    expect(listener).not.toHaveBeenCalled();
  });

  it('replaces the state with a scenario and drops the sequence that was running', async () => {
    await call(repo.start());
    repo.load(createSampleSnapshot({ status: 'problem' }));
    seen = [];

    await vi.advanceTimersByTimeAsync(10_000);

    expect(seen).toHaveLength(0);
    expect(
      await Promise.all([repo.getSnapshot(), vi.advanceTimersByTimeAsync(100)]).then(([s]) => s),
    ).toMatchObject({
      status: 'problem',
    });
  });

  it('holds the reads until a scenario is loaded, for the loading state', async () => {
    repo.hold();
    let answered = false;
    void repo.getSnapshot().then(() => {
      answered = true;
    });

    await vi.advanceTimersByTimeAsync(5000);
    expect(answered).toBe(false);

    repo.load(OFF());
    await vi.advanceTimersByTimeAsync(100);
    expect(answered).toBe(true);
  });

  it('gives a history series without data for the periods the server was off', async () => {
    const promise = repo.getHistory({ metric: 'cpu', range: '24h' });
    await vi.advanceTimersByTimeAsync(100);
    const history = await promise;

    expect(history.series.length).toBeGreaterThan(1);
    expect(history.gaps.length).toBeGreaterThan(0);
  });
});
