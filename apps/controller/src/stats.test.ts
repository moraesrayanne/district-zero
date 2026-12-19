import { ContainerStats } from '@dz/shared/controller';
import { describe, expect, it } from 'vitest';

import { DockerStatsResponse, toContainerStats } from './stats';

const OBSERVED_AT = '2026-01-01T10:05:00.000Z';

// Hand-written, in the shape of Docker's ContainerStats response.
function synthetic(overrides: Record<string, unknown> = {}): DockerStatsResponse {
  return DockerStatsResponse.parse({
    cpu_stats: {
      cpu_usage: { total_usage: 2_000_000_000 },
      system_cpu_usage: 20_000_000_000,
      online_cpus: 4,
    },
    precpu_stats: {
      cpu_usage: { total_usage: 1_000_000_000 },
      system_cpu_usage: 10_000_000_000,
      online_cpus: 4,
    },
    memory_stats: {
      usage: 1_000_000,
      limit: 8_000_000,
      stats: { inactive_file: 200_000, active_file: 50_000 },
    },
    networks: {
      eth0: { rx_bytes: 100, tx_bytes: 50 },
      eth1: { rx_bytes: 10, tx_bytes: 5 },
    },
    ...overrides,
  });
}

describe('toContainerStats', () => {
  it('converts a cgroup v2 response', () => {
    const stats = toContainerStats(synthetic(), OBSERVED_AT);

    expect(stats).toEqual({
      observedAt: OBSERVED_AT,
      cpuPercent: 40,
      onlineCpus: 4,
      memoryBytes: 800_000,
      memoryLimitBytes: 8_000_000,
      networkRxBytes: 110,
      networkTxBytes: 55,
    });
    expect(ContainerStats.safeParse(stats).success).toBe(true);
  });

  it('converts a cgroup v1 response', () => {
    const response = synthetic({
      memory_stats: {
        usage: 5_000_000,
        limit: 8_000_000,
        stats: { total_inactive_file: 1_500_000, cache: 2_000_000 },
      },
    });

    expect(toContainerStats(response, OBSERVED_AT).memoryBytes).toBe(3_500_000);
  });

  it('keeps the whole usage when there is no inactive file figure', () => {
    const response = synthetic({ memory_stats: { usage: 700, limit: 1000 } });

    expect(toContainerStats(response, OBSERVED_AT).memoryBytes).toBe(700);
  });

  it('never subtracts below zero', () => {
    const response = synthetic({
      memory_stats: { usage: 100, limit: 1000, stats: { inactive_file: 900 } },
    });

    expect(toContainerStats(response, OBSERVED_AT).memoryBytes).toBe(100);
  });

  it('answers 0 CPU when the previous reading is zeroed', () => {
    const response = synthetic({
      precpu_stats: { cpu_usage: { total_usage: 0 }, system_cpu_usage: 0 },
    });

    expect(toContainerStats(response, OBSERVED_AT).cpuPercent).toBe(0);
  });

  it('answers 0 CPU when a delta is zero or negative', () => {
    const idle = synthetic({
      cpu_stats: {
        cpu_usage: { total_usage: 1_000_000_000 },
        system_cpu_usage: 20_000_000_000,
        online_cpus: 4,
      },
    });
    const backwards = synthetic({
      cpu_stats: {
        cpu_usage: { total_usage: 2_000_000_000 },
        system_cpu_usage: 5_000_000_000,
        online_cpus: 4,
      },
    });

    expect(toContainerStats(idle, OBSERVED_AT).cpuPercent).toBe(0);
    expect(toContainerStats(backwards, OBSERVED_AT).cpuPercent).toBe(0);
  });

  it('scales the CPU by the number of online CPUs', () => {
    const response = synthetic({
      cpu_stats: {
        cpu_usage: { total_usage: 2_000_000_000 },
        system_cpu_usage: 20_000_000_000,
        online_cpus: 2,
      },
    });

    expect(toContainerStats(response, OBSERVED_AT)).toMatchObject({
      cpuPercent: 20,
      onlineCpus: 2,
    });
  });

  it('falls back to the per-CPU list, then to one CPU', () => {
    const withList = synthetic({
      cpu_stats: {
        cpu_usage: { total_usage: 2_000_000_000, percpu_usage: [1, 2, 3] },
        system_cpu_usage: 20_000_000_000,
      },
    });
    const bare = synthetic({
      cpu_stats: { cpu_usage: { total_usage: 2_000_000_000 }, system_cpu_usage: 20_000_000_000 },
    });

    expect(toContainerStats(withList, OBSERVED_AT).onlineCpus).toBe(3);
    expect(toContainerStats(bare, OBSERVED_AT).onlineCpus).toBe(1);
  });

  it('reports zero network when the container has no interfaces', () => {
    const response = synthetic({ networks: undefined });

    expect(toContainerStats(response, OBSERVED_AT)).toMatchObject({
      networkRxBytes: 0,
      networkTxBytes: 0,
    });
  });
});

describe('DockerStatsResponse', () => {
  it('refuses a response without the memory figures', () => {
    expect(DockerStatsResponse.safeParse({ cpu_stats: {}, precpu_stats: {} }).success).toBe(false);
  });
});
