import { type ContainerStats } from '@dz/shared/controller';
import { type Clock } from '../../platform/clock';
import { type EventBus } from '../../platform/events';
import { type Db } from '../../platform/db';
import { type Logger } from '../../platform/logger';
import { createCollector } from './collector';
import { createHistory, type History } from './history';
import { type DiskUsage } from './ports';
import { createMetricsRepository } from './repository';
import { createRetention } from './retention';
import { createRollup } from './rollup';

export { createMetricsRoutes } from './routes';
export type { History } from './history';
export type { DiskReading, DiskUsage } from './ports';

export interface MetricsDeps {
  controller: { getStats(): Promise<ContainerStats | null> };
  disk: DiskUsage;
  clock: Clock;
  events: Pick<EventBus, 'publish'>;
  logger: Pick<Logger, 'warn' | 'info' | 'error'>;
}

export interface Metrics {
  // What the routes read.
  history: History;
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
    history: createHistory(db, deps.clock),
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
