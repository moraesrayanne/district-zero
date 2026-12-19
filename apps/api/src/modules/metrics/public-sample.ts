import { type MetricSample } from '@dz/shared';
import { type NewSample } from './repository';

// What leaves the module: the same numbers of the row, in the names of the contract.
export function toMetricSample(row: NewSample): MetricSample {
  return {
    at: row.at.toISOString(),
    state: row.state,
    cpu: row.cpuPercent,
    memUsed: row.memUsedBytes,
    memLimit: row.memLimitBytes,
    netRx: row.netRxBps,
    netTx: row.netTxBps,
    diskUsed: row.diskUsedBytes,
    diskTotal: row.diskTotalBytes,
  };
}
