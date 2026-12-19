import type { GapReason, MetricsHistoryResponse } from '@dz/shared';

import type { MetricId } from '@/shared/ui/metrics';
import { formatPercent, formatRate } from '@/shared/utils/number';

export interface ChartLine {
  label: string;
  values: (number | null)[];
  format: (value: number) => string;
  // The second line of a chart is dashed, so it is told apart without depending on its color.
  dashed: boolean;
}

export interface ChartGap {
  from: number;
  to: number;
  reason: GapReason;
}

// What the chart draws: `percent` is fixed from 0 to 100, `rate` fits its highest value.
export interface ChartModel {
  metric: MetricId;
  at: number[];
  lines: ChartLine[];
  scale: 'percent' | 'rate';
  gaps: ChartGap[];
}

function shareOf(used: (number | null)[], total: (number | null)[]): (number | null)[] {
  return used.map((value, index) => {
    const whole = total[index];
    if (value === null || whole === null || whole === undefined || whole <= 0) return null;
    return Math.min(100, (value / whole) * 100);
  });
}

const percent = (value: number) => formatPercent(value, 0);

// The columns of the history turned into the lines of one metric. Memory and disk are drawn as a
// share of their limit, which is how the cards read them.
export function chartModelOf(history: MetricsHistoryResponse, metric: MetricId): ChartModel {
  const gaps = history.gaps.map((gap) => ({
    from: Date.parse(gap.from),
    to: Date.parse(gap.to),
    reason: gap.reason,
  }));
  const base = { metric, at: history.at, gaps };

  switch (metric) {
    case 'cpu':
      return {
        ...base,
        scale: 'percent',
        lines: [{ label: 'CPU', values: history.cpu, format: percent, dashed: false }],
      };
    case 'mem':
      return {
        ...base,
        scale: 'percent',
        lines: [
          {
            label: 'Memória',
            values: shareOf(history.memUsed, history.memLimit),
            format: percent,
            dashed: false,
          },
        ],
      };
    case 'disk':
      return {
        ...base,
        scale: 'percent',
        lines: [
          {
            label: 'Disco',
            values: shareOf(history.diskUsed, history.diskTotal),
            format: percent,
            dashed: false,
          },
        ],
      };
    case 'net':
      return {
        ...base,
        scale: 'rate',
        lines: [
          { label: 'Entrada', values: history.netRx, format: formatRate, dashed: false },
          { label: 'Saída', values: history.netTx, format: formatRate, dashed: true },
        ],
      };
  }
}

// A few points of the last stretch of the series, for the line of a card: 0 to 100, no gaps.
export const SPARKLINE_POINTS = 48;

export function sparklineOf(history: MetricsHistoryResponse, metric: MetricId): number[] {
  const model = chartModelOf(history, metric);
  const columns = model.lines.map((line) => line.values);
  const combined = model.at.map((_, index) => {
    const parts = columns.map((values) => values[index] ?? null);
    if (parts.every((part) => part === null)) return null;
    return parts.reduce<number>((sum, part) => sum + (part ?? 0), 0);
  });
  const values = combined.filter((value): value is number => value !== null);
  if (values.length === 0) return [];

  const size = Math.max(1, Math.ceil(values.length / SPARKLINE_POINTS));
  const bins: number[] = [];
  for (let start = 0; start < values.length; start += size) {
    const bin = values.slice(start, start + size);
    bins.push(bin.reduce((sum, value) => sum + value, 0) / bin.length);
  }
  if (model.scale === 'percent') return bins;
  const top = Math.max(...bins);
  return top === 0 ? bins.map(() => 0) : bins.map((value) => (value / top) * 100);
}
