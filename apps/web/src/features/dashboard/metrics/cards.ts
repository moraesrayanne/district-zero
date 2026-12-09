import type { MetricSample } from '@dz/shared';

import type { MetricId } from '@/shared/ui/metrics';
import { formatBytes, formatNumber, formatPercent, formatRate } from '@/shared/utils/number';

// A sample older than this is not "now": the card says it has no update instead of showing it.
export const STALE_AFTER_MS = 15_000;

export interface CardValue {
  value: string;
  unit: string;
  caption: string | undefined;
}

// off: the server is stopped; stale: nothing recent (the API or the stream is out, or the
// controller does not answer).
export type CardState =
  { kind: 'loading' } | { kind: 'off' } | { kind: 'stale' } | ({ kind: 'value' } & CardValue);

function share(used: number | null, total: number | null): string | undefined {
  if (used === null || total === null || total <= 0) return undefined;
  return formatPercent((used / total) * 100, 0);
}

function valueOf(metric: MetricId, sample: MetricSample): CardValue {
  switch (metric) {
    case 'cpu':
      return {
        value: formatNumber(sample.cpu, 0),
        unit: sample.cpu === null ? '' : '%',
        caption: undefined,
      };
    case 'mem':
      return {
        value: formatBytes(sample.memUsed),
        unit: sample.memLimit === null ? '' : ` / ${formatBytes(sample.memLimit)}`,
        caption: share(sample.memUsed, sample.memLimit),
      };
    case 'disk':
      return {
        value: formatBytes(sample.diskUsed),
        unit: sample.diskTotal === null ? '' : ` / ${formatBytes(sample.diskTotal)}`,
        caption: share(sample.diskUsed, sample.diskTotal),
      };
    case 'net': {
      const { netRx, netTx } = sample;
      if (netRx === null || netTx === null) return { value: '—', unit: '', caption: undefined };
      return {
        value: formatRate(netRx + netTx),
        unit: '',
        caption: `↑${formatRate(netTx)} ↓${formatRate(netRx)}`,
      };
    }
  }
}

// What a card shows for the latest sample. `sample` is undefined while the first read is on the
// way and null when the API has no recent one. The disk is read with the server off, too.
export function cardStateOf(
  metric: MetricId,
  sample: MetricSample | null | undefined,
  nowMs: number,
): CardState {
  if (sample === undefined) return { kind: 'loading' };
  if (sample === null || nowMs - Date.parse(sample.at) > STALE_AFTER_MS) return { kind: 'stale' };
  if (metric === 'disk') {
    return sample.diskUsed === null
      ? { kind: 'stale' }
      : { kind: 'value', ...valueOf(metric, sample) };
  }
  if (sample.state === 'stopped') return { kind: 'off' };
  if (sample.state === 'unavailable') return { kind: 'stale' };
  return { kind: 'value', ...valueOf(metric, sample) };
}
