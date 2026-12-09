import type { MetricsHistoryResponse, MetricsRange } from '@dz/shared';

import { METRIC_LABELS, type MetricId } from '@/shared/ui/metrics';
import { formatShortDayTime } from '../format';
import { formatTime } from '@/shared/utils/datetime';
import { chartModelOf, type ChartLine } from './chart-model';

export const GAP_LABELS = { server_off: 'Servidor desligado', no_data: 'Sem dados' } as const;

const RANGE_TEXT: Record<MetricsRange, string> = {
  '1h': 'na última hora',
  '24h': 'nas últimas 24 horas',
  '7d': 'nos últimos 7 dias',
};

const MAX_GAPS_LISTED = 6;

function instantOf(ms: number, range: MetricsRange): string {
  const iso = new Date(ms).toISOString();
  return range === '7d' ? formatShortDayTime(iso) : formatTime(iso);
}

function statsOf(line: ChartLine, at: number[]) {
  let sum = 0;
  let count = 0;
  let top: { value: number; at: number } | null = null;
  line.values.forEach((value, index) => {
    if (value === null) return;
    sum += value;
    count += 1;
    const when = at[index];
    if (when !== undefined && (top === null || value > top.value)) top = { value, at: when };
  });
  return count === 0 || top === null
    ? null
    : { average: sum / count, top: top as { value: number; at: number } };
}

function describeLine(line: ChartLine, at: number[], range: MetricsRange, named: boolean) {
  const stats = statsOf(line, at);
  const prefix = named ? `${line.label.toLowerCase()} ` : '';
  if (stats === null) return `${prefix}sem valores`;
  const { average, top } = stats;
  return `${prefix}média ${line.format(average)}, máximo ${line.format(top.value)} às ${instantOf(top.at, range)}`;
}

// The text that stands for the chart for whoever cannot see it: the average, the peak and the
// periods without data, with their reason. "CPU nas últimas 24 horas: média 23%, máximo 87% às
// 21:10. Servidor desligado das 03:00 às 03:20."
export function summarizeHistory(
  history: MetricsHistoryResponse,
  metric: MetricId,
  range: MetricsRange,
): string {
  const model = chartModelOf(history, metric);
  const named = model.lines.length > 1;
  const parts = model.lines.map((line) => describeLine(line, model.at, range, named));
  const hasValues = model.lines.some((line) => line.values.some((value) => value !== null));
  const head = `${METRIC_LABELS[metric]} ${RANGE_TEXT[range]}: ${
    hasValues ? parts.join('; ') : 'sem valores no período'
  }.`;

  const listed = model.gaps.slice(0, MAX_GAPS_LISTED).map((gap) => {
    return `${GAP_LABELS[gap.reason]} das ${instantOf(gap.from, range)} às ${instantOf(gap.to, range)}.`;
  });
  const hidden = model.gaps.length - listed.length;
  if (hidden > 0) listed.push(`E mais ${hidden} ${hidden === 1 ? 'período' : 'períodos'}.`);
  return [head, ...listed].join(' ');
}
