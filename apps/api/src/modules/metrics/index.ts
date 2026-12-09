import { type ContainerStats } from '@dz/shared/controller';
import { type Clock } from '../../platform/clock';
import { type Db } from '../../platform/db';
import { type Logger } from '../../platform/logger';
import { createCollector } from './collector';
import { type DiskUsage } from './ports';
import { createMetricsRepository } from './repository';
import { createRetention } from './retention';
import { createRollup } from './rollup';

export type { DiskReading, DiskUsage } from './ports';

export interface MetricsDeps {
  controller: { getStats(): Promise<ContainerStats | null> };
  disk: DiskUsage;
  clock: Clock;
  logger: Pick<Logger, 'warn' | 'info' | 'error'>;
}

export interface Metrics {
  // Catches up with the minutes and the cleaning the last run left, then starts the sampling.
  start(): Promise<void>;
  stop(): void;
}

// The only thing the composition root knows about the metrics module.
export function createMetrics(db: Db, deps: MetricsDeps): Metrics {
  const repository = createMetricsRepository(db);
  const collector = createCollector({ ...deps, repository });
  const rollup = createRollup({ ...deps, repository });
  const retention = createRetention({ ...deps, repository });

  return {
    async start() {
      await retention.start();
      await rollup.start();
      collector.start();
    },
    stop() {
      collector.stop();
      rollup.stop();
      retention.stop();
    },
  };
}
