import { describe, expect, it } from 'vitest';
import { MetricsCurrentResponse, MetricsHistoryQuery, MetricsHistoryResponse } from './metrics';

const history = {
  range: '1h',
  from: '2026-03-04T09:00:35.000Z',
  to: '2026-03-04T09:00:45.000Z',
  stepSeconds: 5,
  at: [1_772_614_835_000, 1_772_614_840_000],
  cpu: [10, null],
  memUsed: [1_000, null],
  memLimit: [8_000, null],
  netRx: [100, null],
  netTx: [200, null],
  diskUsed: [40, 40],
  diskTotal: [100, 100],
  gaps: [{ from: '2026-03-04T09:00:40.000Z', to: '2026-03-04T09:00:45.000Z', reason: 'no_data' }],
};

describe('MetricsHistoryResponse', () => {
  it('accepts series with the same length as `at`', () => {
    expect(MetricsHistoryResponse.parse(history)).toEqual(history);
  });

  it('accepts the history of a window with no point', () => {
    const empty = {
      ...history,
      at: [],
      cpu: [],
      memUsed: [],
      memLimit: [],
      netRx: [],
      netTx: [],
      diskUsed: [],
      diskTotal: [],
      gaps: [],
    };

    expect(MetricsHistoryResponse.safeParse(empty).success).toBe(true);
  });

  it('refuses a series that is shorter than `at`', () => {
    expect(MetricsHistoryResponse.safeParse({ ...history, netTx: [200] }).success).toBe(false);
  });

  it('refuses a series that is longer than `at`', () => {
    expect(MetricsHistoryResponse.safeParse({ ...history, diskUsed: [1, 2, 3] }).success).toBe(
      false,
    );
  });

  it('refuses a gap with a reason that does not exist', () => {
    const gaps = [{ ...history.gaps[0], reason: 'broken' }];

    expect(MetricsHistoryResponse.safeParse({ ...history, gaps }).success).toBe(false);
  });
});

describe('MetricsHistoryQuery', () => {
  it.each(['1h', '24h', '7d'])('accepts %s', (range) => {
    expect(MetricsHistoryQuery.parse({ range })).toEqual({ range });
  });

  it.each(['30d', '', '1H'])('refuses "%s"', (range) => {
    expect(MetricsHistoryQuery.safeParse({ range }).success).toBe(false);
  });
});

describe('MetricsCurrentResponse', () => {
  it('accepts no sample', () => {
    expect(MetricsCurrentResponse.parse({ sample: null })).toEqual({ sample: null });
  });
});
