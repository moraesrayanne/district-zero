import type { ContainerStats } from '@dz/shared/controller';
import { z } from 'zod';

const counter = z.number().nonnegative();

const CpuSample = z.object({
  cpu_usage: z.object({
    total_usage: counter,
    percpu_usage: z.array(counter).optional(),
  }),
  system_cpu_usage: counter.optional(),
  online_cpus: counter.optional(),
});

export const DockerStatsResponse = z.object({
  cpu_stats: CpuSample,
  precpu_stats: CpuSample,
  memory_stats: z.object({
    usage: counter,
    limit: counter,
    // cgroup v2 reports `inactive_file`, cgroup v1 reports `total_inactive_file`.
    stats: z
      .object({ inactive_file: counter.optional(), total_inactive_file: counter.optional() })
      .optional(),
  }),
  networks: z.record(z.string(), z.object({ rx_bytes: counter, tx_bytes: counter })).optional(),
});
export type DockerStatsResponse = z.infer<typeof DockerStatsResponse>;

function onlineCpus(sample: z.infer<typeof CpuSample>): number {
  if (sample.online_cpus) return Math.floor(sample.online_cpus);
  return sample.cpu_usage.percpu_usage?.length || 1;
}

// Same arithmetic as `docker stats`. The first reading has no previous one (zeroed `precpu_stats`),
// so there is no interval to measure and the answer is 0.
function cpuPercent(response: DockerStatsResponse, cpus: number): number {
  const { cpu_stats: current, precpu_stats: previous } = response;
  const previousSystem = previous.system_cpu_usage ?? 0;
  if (previousSystem <= 0) return 0;
  const cpuDelta = current.cpu_usage.total_usage - previous.cpu_usage.total_usage;
  const systemDelta = (current.system_cpu_usage ?? 0) - previousSystem;
  if (cpuDelta <= 0 || systemDelta <= 0) return 0;
  return (cpuDelta / systemDelta) * cpus * 100;
}

// Page cache that the kernel can reclaim does not count as used, as in `docker stats`.
function memoryBytes(memory: DockerStatsResponse['memory_stats']): number {
  const inactive = memory.stats?.total_inactive_file ?? memory.stats?.inactive_file ?? 0;
  if (inactive >= memory.usage) return memory.usage;
  return memory.usage - inactive;
}

export function toContainerStats(
  response: DockerStatsResponse,
  observedAt: string,
): ContainerStats {
  const cpus = onlineCpus(response.cpu_stats);
  let rx = 0;
  let tx = 0;
  for (const network of Object.values(response.networks ?? {})) {
    rx += network.rx_bytes;
    tx += network.tx_bytes;
  }
  return {
    observedAt,
    cpuPercent: cpuPercent(response, cpus),
    onlineCpus: cpus,
    memoryBytes: Math.trunc(memoryBytes(response.memory_stats)),
    memoryLimitBytes: Math.trunc(response.memory_stats.limit),
    networkRxBytes: Math.trunc(rx),
    networkTxBytes: Math.trunc(tx),
  };
}
