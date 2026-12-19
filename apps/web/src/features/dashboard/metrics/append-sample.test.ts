import { describe, expect, it } from 'vitest';

import { makeMetricSample, makeMetricsHistory } from '@/test/msw';

import { appendSample } from './append-sample';

const STEP = 5000;
const END = Date.parse('2026-12-08T12:00:00.000Z');

// Twelve points of 5 s, the last one starting at END.
const history = (cpu?: (index: number) => number | null) =>
  makeMetricsHistory({ range: '1h', points: 12, endsAt: END, ...(cpu && { cpu }) });
const sampleAt = (at: number, overrides = {}) =>
  makeMetricSample({ at: new Date(at).toISOString(), ...overrides });

describe('appendSample', () => {
  it('puts the sample in the point of its own instant', () => {
    const base = history();
    const result = appendSample(base, sampleAt(base.at[5]! + 1000, { cpu: 80 }));

    expect(result.cpu[5]).toBe(80);
    expect(result.cpu[4]).toBe(20);
    expect(result.at).toEqual(base.at);
  });

  it('leaves one point when the same sample arrives twice', () => {
    const base = history();
    const sample = sampleAt(END + 1000, { cpu: 80 });

    const once = appendSample(base, sample);

    expect(appendSample(once, sample)).toEqual(once);
  });

  it('moves the window forward when the sample is past its end', () => {
    const base = history();
    const result = appendSample(base, sampleAt(END + 2 * STEP, { cpu: 80 }));

    expect(result.cpu).toHaveLength(12);
    expect(result.at.at(-1)).toBe(END + 2 * STEP);
    expect(result.cpu.at(-1)).toBe(80);
    // What was collected stays, two points earlier; the points between are not collected yet.
    expect(result.cpu[9]).toBe(20);
    expect(result.cpu[10]).toBeNull();
    expect(Date.parse(result.to)).toBe(Date.parse(base.to) + 2 * STEP);
  });

  it('drops a sample older than the window', () => {
    const base = history();

    expect(appendSample(base, sampleAt(base.at[0]! - STEP))).toBe(base);
  });

  it('marks the server as off while samples say stopped, and extends it', () => {
    const base = history((index) => (index >= 8 ? null : 20));
    const stopped = { state: 'stopped', cpu: null, memUsed: null, netRx: null, netTx: null };

    const first = appendSample(base, sampleAt(base.at[8]!, stopped));
    expect(first.gaps).toEqual([
      {
        from: new Date(base.at[8]!).toISOString(),
        to: new Date(base.at[9]!).toISOString(),
        reason: 'server_off',
      },
    ]);

    const second = appendSample(first, sampleAt(base.at[9]!, stopped));
    expect(second.gaps).toEqual([
      {
        from: new Date(base.at[8]!).toISOString(),
        to: new Date(base.at[10]!).toISOString(),
        reason: 'server_off',
      },
    ]);
  });

  it('says no data when the controller does not answer', () => {
    const base = history((index) => (index >= 8 ? null : 20));

    const result = appendSample(
      base,
      sampleAt(base.at[8]!, { state: 'unavailable', cpu: null, memUsed: null }),
    );

    expect(result.gaps.map((gap) => gap.reason)).toEqual(['no_data']);
  });

  it('cuts the gap around a point that was measured', () => {
    const base = {
      ...history((index) => (index >= 4 && index < 7 ? null : 20)),
    };
    const withGap = {
      ...base,
      gaps: [
        {
          from: new Date(base.at[4]!).toISOString(),
          to: new Date(base.at[7]!).toISOString(),
          reason: 'server_off' as const,
        },
      ],
    };

    const result = appendSample(withGap, sampleAt(base.at[5]!, { cpu: 50 }));

    expect(result.cpu[5]).toBe(50);
    expect(result.gaps).toEqual([
      {
        from: new Date(base.at[4]!).toISOString(),
        to: new Date(base.at[5]!).toISOString(),
        reason: 'server_off',
      },
      {
        from: new Date(base.at[6]!).toISOString(),
        to: new Date(base.at[7]!).toISOString(),
        reason: 'server_off',
      },
    ]);
  });

  it('keeps the last disk reading when the sample has none', () => {
    const base = history();

    const result = appendSample(base, sampleAt(END, { diskUsed: null, diskTotal: null }));

    expect(result.diskUsed.at(-1)).toBe(base.diskUsed.at(-1));
  });
});
