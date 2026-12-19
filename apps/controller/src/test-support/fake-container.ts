import type { ContainerState, ContainerStats, PowerResult } from '@dz/shared/controller';
import { vi } from 'vitest';

import type { GameContainer } from '../game-container';
import { logLine } from './log-helpers';

export const STATE: ContainerState = {
  status: 'running',
  running: true,
  startedAt: '2026-01-01T10:00:00.000Z',
  finishedAt: null,
  exitCode: null,
  oomKilled: false,
  restartCount: 0,
  observedAt: '2026-01-01T10:05:00.000Z',
};

export const STATS: ContainerStats = {
  observedAt: '2026-01-01T10:05:00.000Z',
  cpuPercent: 12.5,
  onlineCpus: 4,
  memoryBytes: 1_000_000,
  memoryLimitBytes: 2_000_000,
  networkRxBytes: 10,
  networkTxBytes: 20,
};

export function createFakeContainer() {
  return {
    inspect: vi.fn<GameContainer['inspect']>(() => Promise.resolve(STATE)),
    stats: vi.fn<GameContainer['stats']>(() => Promise.resolve(STATS)),
    start: vi.fn<GameContainer['start']>(() => Promise.resolve<PowerResult>({ changed: true })),
    stop: vi.fn<GameContainer['stop']>(() => Promise.resolve<PowerResult>({ changed: true })),
    restart: vi.fn<GameContainer['restart']>(() =>
      Promise.resolve<PowerResult>({ changed: false }),
    ),
    logs: vi.fn<GameContainer['logs']>(async function* () {
      await Promise.resolve();
      yield logLine('line one');
    }),
  };
}
