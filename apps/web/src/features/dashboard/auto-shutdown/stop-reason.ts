import type { DashboardSnapshot } from '../types';

// The game takes up to 2 minutes to save the world, so the server is "off" up to that long after
// the automatic shutdown ordered the stop.
const IDLE_STOP_TOLERANCE_MS = 2 * 60_000;

// Why the server is off, for the line under the badge. A stop that matches the last one by
// inactivity is "idle"; any other stop the Painel sees is "manual"; with no stop in view, nothing.
export function stopReasonOf(
  stoppedAt: DashboardSnapshot['stoppedAt'],
  lastIdleStopAt: string | null,
): DashboardSnapshot['stopReason'] {
  if (stoppedAt === null) return null;
  if (lastIdleStopAt === null) return 'manual';
  const gap = Math.abs(Date.parse(stoppedAt) - Date.parse(lastIdleStopAt));
  return gap <= IDLE_STOP_TOLERANCE_MS ? 'idle' : 'manual';
}
