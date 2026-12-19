import { describe, expect, it } from 'vitest';

import { makeMetricsHistory } from '@/test/msw';

import { chartModelOf, SPARKLINE_POINTS, sparklineOf } from './chart-model';

describe('chartModelOf', () => {
  it('draws the CPU as it comes', () => {
    const model = chartModelOf(makeMetricsHistory({ cpu: (index) => index * 10 }), 'cpu');

    expect(model.scale).toBe('percent');
    expect(model.lines).toHaveLength(1);
    expect(model.lines[0]?.values[3]).toBe(30);
  });

  it('draws memory and disk as a share of their limit', () => {
    const history = makeMetricsHistory();

    expect(chartModelOf(history, 'mem').lines[0]?.values[0]).toBeCloseTo(37.5);
    expect(chartModelOf(history, 'disk').lines[0]?.values[0]).toBeCloseTo(40);
  });

  it('leaves a hole where the limit is not known', () => {
    const history = { ...makeMetricsHistory({ points: 2 }), memLimit: [null, 0] };

    expect(chartModelOf(history, 'mem').lines[0]?.values).toEqual([null, null]);
  });

  it('draws the network as two lines, the second one dashed', () => {
    const model = chartModelOf(makeMetricsHistory(), 'net');

    expect(model.scale).toBe('rate');
    expect(model.lines.map((line) => [line.label, line.dashed])).toEqual([
      ['Entrada', false],
      ['Saída', true],
    ]);
  });

  it('carries the gaps in milliseconds', () => {
    const history = {
      ...makeMetricsHistory(),
      gaps: [
        {
          from: '2026-12-08T12:00:00.000Z',
          to: '2026-12-08T12:10:00.000Z',
          reason: 'no_data' as const,
        },
      ],
    };

    expect(chartModelOf(history, 'cpu').gaps).toEqual([
      {
        from: Date.parse('2026-12-08T12:00:00Z'),
        to: Date.parse('2026-12-08T12:10:00Z'),
        reason: 'no_data',
      },
    ]);
  });
});

describe('sparklineOf', () => {
  it('is empty when nothing was measured', () => {
    expect(sparklineOf(makeMetricsHistory({ cpu: () => null }), 'cpu')).toEqual([]);
  });

  it('keeps at most the points of a card, skipping the holes', () => {
    const history = makeMetricsHistory({
      points: 720,
      cpu: (index) => (index % 2 === 0 ? null : 50),
    });

    const line = sparklineOf(history, 'cpu');

    expect(line.length).toBeLessThanOrEqual(SPARKLINE_POINTS);
    expect(line.every((value) => value === 50)).toBe(true);
  });

  it('puts the network between 0 and 100, the highest point on top', () => {
    const line = sparklineOf(makeMetricsHistory(), 'net');

    expect(Math.max(...line)).toBe(100);
    expect(Math.min(...line)).toBeGreaterThanOrEqual(0);
  });
});
