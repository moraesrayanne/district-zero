import { type ContainerStats } from '@dz/shared/controller';

// Older than this, the previous reading is too far away to say how fast the network is moving.
export const MAX_RATE_GAP_MS = 15_000;

export interface NetworkCounters {
  atMs: number;
  rx: number;
  tx: number;
}

export interface NetworkRates {
  rxBps: number | null;
  txBps: number | null;
}

const NO_RATES: NetworkRates = { rxBps: null, txBps: null };

// `docker stats` goes to onlineCpus * 100; the panel shows 0 to 100 of the whole machine.
export function cpuShare(stats: Pick<ContainerStats, 'cpuPercent' | 'onlineCpus'>): number | null {
  if (stats.onlineCpus <= 0) return null;
  return Math.min(100, stats.cpuPercent / stats.onlineCpus);
}

export function networkRates(
  previous: NetworkCounters | null,
  current: NetworkCounters,
): NetworkRates {
  if (previous === null) return NO_RATES;
  const seconds = (current.atMs - previous.atMs) / 1000;
  if (seconds <= 0 || current.atMs - previous.atMs > MAX_RATE_GAP_MS) return NO_RATES;
  // A counter that went back means the container restarted in between.
  if (current.rx < previous.rx || current.tx < previous.tx) return NO_RATES;
  return {
    rxBps: Math.round((current.rx - previous.rx) / seconds),
    txBps: Math.round((current.tx - previous.tx) / seconds),
  };
}
