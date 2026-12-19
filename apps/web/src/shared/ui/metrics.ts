export const METRIC_IDS = ['cpu', 'mem', 'disk', 'net'] as const;

export type MetricId = (typeof METRIC_IDS)[number];

export const METRIC_LABELS: Record<MetricId, string> = {
  cpu: 'CPU',
  mem: 'Memória',
  disk: 'Disco',
  net: 'Rede',
};

export const HISTORY_RANGES = ['1h', '24h', '7d'] as const;

export type HistoryRange = (typeof HISTORY_RANGES)[number];

export const RANGE_LABELS: Record<HistoryRange, string> = {
  '1h': '1 h',
  '24h': '24 h',
  '7d': '7 dias',
};

const SPARK_WIDTH = 120;

// Values are a percent of the card's height (0 at the bottom), spread evenly across the width.
export function sparklinePath(values: readonly number[], height: number): string {
  if (values.length === 0) return '';
  const step = values.length > 1 ? SPARK_WIDTH / (values.length - 1) : 0;
  return values
    .map((value, index) => {
      const x = Number((index * step).toFixed(1));
      const y = Number((height - (value / 100) * height).toFixed(1));
      return `${index === 0 ? 'M' : 'L'}${x} ${y}`;
    })
    .join(' ');
}
