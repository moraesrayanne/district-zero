import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { formatPlayTime, timeSummary } from '../format';
import { createSampleSnapshot } from '../mock/data';
import type { DashboardSnapshot } from '../types';

import { useLiveSnapshot } from './useDashboard';

// The real mode: the sample mode keeps the clock of its own snapshots.
vi.mock('../config', () => ({ DASHBOARD_MOCK: false }));

const START = new Date('2026-12-08T02:08:00.000Z');
const JOINED = '2026-12-08T02:08:30.000Z';
const SECOND_MS = 1000;

// What the API sends: `now` is the instant of the last change of state, which is not the present.
function snapshotAt(observedAt: string): DashboardSnapshot {
  return createSampleSnapshot({
    status: 'on',
    startedAt: START.toISOString(),
    startedApprox: false,
    now: observedAt,
    players: [{ name: 'Jogador1', joinedAt: JOINED }],
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useLiveSnapshot in the real mode', () => {
  it('keeps the durations rising while a new snapshot arrives every second', () => {
    const { result, rerender } = renderHook(({ snapshot }) => useLiveSnapshot(snapshot), {
      initialProps: { snapshot: snapshotAt(START.toISOString()) },
    });
    expect(timeSummary(result.current as DashboardSnapshot).value).toBe('agora mesmo');

    // The metrics and the players come every few seconds: each one is another object.
    for (let second = 1; second <= 120; second += 1) {
      act(() => {
        vi.advanceTimersByTime(SECOND_MS);
      });
      rerender({ snapshot: snapshotAt(START.toISOString()) });
    }

    const live = result.current as DashboardSnapshot;
    expect(timeSummary(live)).toEqual({ label: 'Tempo ligado', value: '2 min' });
    expect(formatPlayTime(JOINED, live.now)).toBe('1 min');

    act(() => {
      vi.advanceTimersByTime(30 * 60 * SECOND_MS);
    });
    const later = result.current as DashboardSnapshot;
    expect(timeSummary(later).value).toBe('32 min');
    expect(formatPlayTime(JOINED, later.now)).toBe('31 min');
  });

  it('counts from the real instant even when the state was observed long before', () => {
    const { result } = renderHook(() => useLiveSnapshot(snapshotAt('2026-12-08T02:08:01.000Z')));

    act(() => {
      vi.advanceTimersByTime(29 * 60 * SECOND_MS);
    });

    expect(timeSummary(result.current as DashboardSnapshot).value).toBe('29 min');
  });
});
