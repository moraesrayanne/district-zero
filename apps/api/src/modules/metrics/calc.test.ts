import { describe, expect, it } from 'vitest';
import { cpuShare, MAX_RATE_GAP_MS, networkRates } from './calc';

describe('cpuShare', () => {
  it('turns the percent of the cores into a percent of the whole machine', () => {
    expect(cpuShare({ cpuPercent: 150, onlineCpus: 4 })).toBe(37.5);
  });

  it('never goes above 100', () => {
    expect(cpuShare({ cpuPercent: 430, onlineCpus: 4 })).toBe(100);
  });

  it('is null when there are no cores to divide by', () => {
    expect(cpuShare({ cpuPercent: 50, onlineCpus: 0 })).toBeNull();
  });
});

describe('networkRates', () => {
  const first = { atMs: 1_000_000, rx: 1_000, tx: 5_000 };

  it('divides the difference by the time between the readings', () => {
    const second = { atMs: 1_005_000, rx: 3_500, tx: 5_500 };

    expect(networkRates(first, second)).toEqual({ rxBps: 500, txBps: 100 });
  });

  it('has no rate for the first reading', () => {
    expect(networkRates(null, first)).toEqual({ rxBps: null, txBps: null });
  });

  it('has no rate when a counter went back, as after a restart of the container', () => {
    const second = { atMs: 1_005_000, rx: 200, tx: 9_000 };

    expect(networkRates(first, second)).toEqual({ rxBps: null, txBps: null });
  });

  it('has no rate when the previous reading is too old', () => {
    const second = { atMs: first.atMs + MAX_RATE_GAP_MS + 1, rx: 9_000, tx: 9_000 };

    expect(networkRates(first, second)).toEqual({ rxBps: null, txBps: null });
  });

  it('accepts a reading exactly at the limit of the gap', () => {
    const second = { atMs: first.atMs + MAX_RATE_GAP_MS, rx: 16_000, tx: 5_000 };

    expect(networkRates(first, second)).toEqual({ rxBps: 1_000, txBps: 0 });
  });

  it('has no rate when the time did not move', () => {
    expect(networkRates(first, { ...first, rx: 2_000 })).toEqual({ rxBps: null, txBps: null });
  });
});
