import { type ContainerStats } from '@dz/shared/controller';
import { type DzEvent } from '@dz/shared/events';
import { vi } from 'vitest';
import { type DiskUsage } from './ports';

export const events = { publish: vi.fn<(event: DzEvent) => void>() };

export const logger = { warn: vi.fn(), info: vi.fn(), error: vi.fn() };

export function stats(overrides: Partial<ContainerStats> = {}): ContainerStats {
  return {
    observedAt: '2026-01-01T12:00:00.000Z',
    cpuPercent: 100,
    onlineCpus: 4,
    memoryBytes: 2_000,
    memoryLimitBytes: 8_000,
    networkRxBytes: 0,
    networkTxBytes: 0,
    ...overrides,
  };
}

export function fakeDisk() {
  const read = vi.fn(() => Promise.resolve({ usedBytes: 40, totalBytes: 100 }));
  const disk: DiskUsage = { read };
  return { disk, read };
}
