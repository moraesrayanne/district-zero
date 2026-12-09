import type { MetricsRange } from '@dz/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { DASHBOARD_MOCK } from '../config';
import { metricsKeys } from '../keys';
import { metricsApi } from '../metrics/api';

// The server answers a new point to each range every step: 5 s (1 h), 2 min (24 h), 15 min (7 d).
const REFRESH_MS: Record<MetricsRange, number | false> = {
  // The stream appends the points of the last hour.
  '1h': false,
  '24h': 2 * 60_000,
  '7d': 15 * 60_000,
};

// The latest sample, in the cache: the stream replaces it every 5 s, so there is no timer here.
// Only the real mode reads it; the sample mode draws its own numbers.
export function useCurrentMetrics() {
  return useQuery({
    queryKey: metricsKeys.current(),
    queryFn: async ({ signal }) => (await metricsApi.current(signal)).sample,
    enabled: !DASHBOARD_MOCK,
    staleTime: Infinity,
  });
}

// The series of a range. It keeps the one on screen until the next arrives (no blink when the
// range changes) and reads again each step, but only while the tab is visible.
export function useMetricsHistory(range: MetricsRange, enabled = true) {
  return useQuery({
    queryKey: metricsKeys.history(range),
    queryFn: ({ signal }) => metricsApi.history(range, signal),
    enabled: enabled && !DASHBOARD_MOCK,
    staleTime: Infinity,
    refetchInterval: REFRESH_MS[range],
    refetchIntervalInBackground: false,
    placeholderData: (previous) => previous,
  });
}

// Re-renders every `ms`, to tell "recent" from "old" with the clock of this computer.
export function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}
