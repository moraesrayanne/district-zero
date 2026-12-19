import { z } from 'zod';

const IsoUtc = z.iso.datetime();

export const METRICS_RANGES = ['1h', '24h', '7d'] as const;
export const MetricsRange = z.enum(METRICS_RANGES);
export type MetricsRange = z.infer<typeof MetricsRange>;

// running: the numbers of the container are there; stopped: the container is off (only the disk
// is); unavailable: the controller did not answer (only the disk is).
export const METRIC_SAMPLE_STATES = ['running', 'stopped', 'unavailable'] as const;
export const MetricSampleState = z.enum(METRIC_SAMPLE_STATES);
export type MetricSampleState = z.infer<typeof MetricSampleState>;

// Units: cpu in percent of the whole machine (0 to 100), memory and disk in bytes, network in
// bytes per second. null is a value the sample does not have.
export const MetricSample = z.strictObject({
  at: IsoUtc,
  state: MetricSampleState,
  cpu: z.number().nullable(),
  memUsed: z.number().nullable(),
  memLimit: z.number().nullable(),
  netRx: z.number().nullable(),
  netTx: z.number().nullable(),
  diskUsed: z.number().nullable(),
  diskTotal: z.number().nullable(),
});
export type MetricSample = z.infer<typeof MetricSample>;

// Response of GET /api/metrics/current. `sample` is null when the latest sample is too old to be
// called "current" (the API was off, or the collector is stuck).
export const MetricsCurrentResponse = z.strictObject({ sample: MetricSample.nullable() });
export type MetricsCurrentResponse = z.infer<typeof MetricsCurrentResponse>;

export const MetricsHistoryQuery = z.strictObject({ range: MetricsRange });
export type MetricsHistoryQuery = z.infer<typeof MetricsHistoryQuery>;

// server_off: the container was stopped the whole time ("Servidor desligado"); no_data: nothing
// was collected, or the controller did not answer ("Sem dados").
export const GAP_REASONS = ['server_off', 'no_data'] as const;
export const GapReason = z.enum(GAP_REASONS);
export type GapReason = z.infer<typeof GapReason>;

export const MetricsGap = z.strictObject({ from: IsoUtc, to: IsoUtc, reason: GapReason });
export type MetricsGap = z.infer<typeof MetricsGap>;

const Series = z.array(z.number().nullable());

// Response of GET /api/metrics/history, in columns: every series has one value per entry of `at`,
// and null where the point has no data. `at` is the start of each point in epoch milliseconds
// (UTC), the one exception to the ISO dates: it is the smallest form for 700 points and the one
// the chart libraries take as it is.
export const MetricsHistoryResponse = z
  .strictObject({
    range: MetricsRange,
    from: IsoUtc,
    to: IsoUtc,
    stepSeconds: z.number().int().positive(),
    at: z.array(z.number().int()),
    cpu: Series,
    memUsed: Series,
    memLimit: Series,
    netRx: Series,
    netTx: Series,
    diskUsed: Series,
    diskTotal: Series,
    gaps: z.array(MetricsGap),
  })
  .refine(
    (history) =>
      [
        history.cpu,
        history.memUsed,
        history.memLimit,
        history.netRx,
        history.netTx,
        history.diskUsed,
        history.diskTotal,
      ].every((series) => series.length === history.at.length),
    { message: 'every series must have one value per point of `at`' },
  );
export type MetricsHistoryResponse = z.infer<typeof MetricsHistoryResponse>;
