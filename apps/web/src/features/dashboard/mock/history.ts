import type { HistoryGap } from '@/shared/ui/HistoryChart';
import type { HistoryRange, MetricId } from '@/shared/ui/metrics';

import type { HistorySeries } from '../types';

const POINTS: Record<HistoryRange, number> = { '1h': 60, '24h': 96, '7d': 168 };
const SEEDS: Record<MetricId, number> = { cpu: 3, mem: 7, disk: 11, net: 13 };
const BASE: Record<MetricId, number> = { cpu: 35, mem: 62, disk: 51, net: 30 };
const AMPLITUDE: Record<MetricId, number> = { cpu: 18, mem: 6, disk: 0.6, net: 20 };

// The same pseudo-random walk as the design prototype, so the curves look the same.
function walk(metric: MetricId, range: HistoryRange): number[] {
  const count = POINTS[range];
  let seed = SEEDS[metric] + count;
  const random = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  const base = BASE[metric];
  let value = base;
  return Array.from({ length: count }, () => {
    value = Math.max(
      2,
      Math.min(98, value + (random() - 0.5) * AMPLITUDE[metric] * 0.6 + (base - value) * 0.15),
    );
    return value;
  });
}

function offPeriods(range: HistoryRange): HistoryGap[] {
  if (range === '24h')
    return [{ from: 0.33, to: 0.69, label: 'Servidor desligado · 17:40 – 23:10' }];
  if (range === '7d') {
    return [
      { from: 0.1, to: 0.24, label: 'desligado' },
      { from: 0.38, to: 0.6, label: 'desligado' },
      { from: 0.74, to: 0.84, label: 'desligado' },
    ];
  }
  return [];
}

// The disk is measured with the server off too, so it never has gaps. For the other metrics a
// server that is off right now adds a gap at the end (or all of the last hour).
export function sampleHistory({
  metric,
  range,
  serverRunning,
}: {
  metric: MetricId;
  range: HistoryRange;
  serverRunning: boolean;
}): HistorySeries {
  const series = walk(metric, range);
  if (metric === 'disk') return { series, gaps: [] };

  const gaps = offPeriods(range);
  if (serverRunning) return { series, gaps };
  if (range === '1h') {
    return { series, gaps: [{ from: 0, to: 1, label: 'Servidor desligado na última hora' }] };
  }
  return { series, gaps: [...gaps, { from: 0.93, to: 1, label: 'desligado' }] };
}
