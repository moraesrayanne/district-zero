import type { GapReason, MetricSample, MetricsGap, MetricsHistoryResponse } from '@dz/shared';

type Series = (number | null)[];

const SERIES_KEYS = [
  'cpu',
  'memUsed',
  'memLimit',
  'netRx',
  'netTx',
  'diskUsed',
  'diskTotal',
] as const;

const REASON_OF_STATE: Record<MetricSample['state'], GapReason | null> = {
  running: null,
  stopped: 'server_off',
  unavailable: 'no_data',
};

function shiftSeries(series: Series, shift: number): Series {
  return [...series.slice(shift), ...Array<null>(Math.min(shift, series.length)).fill(null)];
}

// A gap that covers the bucket is cut around it. The part after it is only kept when it is not
// the tail of the window: the tail is "not collected yet", and the new sample says it started.
function cutAround(gaps: MetricsGap[], start: number, end: number, oldTo: number): MetricsGap[] {
  return gaps.flatMap((gap) => {
    const from = Date.parse(gap.from);
    const to = Date.parse(gap.to);
    if (to <= start || from >= end) return [gap];
    const kept: MetricsGap[] = [];
    if (from < start) kept.push({ ...gap, to: new Date(start).toISOString() });
    if (to > end && to < oldTo) kept.push({ ...gap, from: new Date(end).toISOString() });
    return kept;
  });
}

function addGap(gaps: MetricsGap[], reason: GapReason, start: number, end: number): MetricsGap[] {
  const startIso = new Date(start).toISOString();
  const endIso = new Date(end).toISOString();
  const touching = gaps.findIndex((gap) => gap.reason === reason && gap.to === startIso);
  if (touching < 0) return [...gaps, { from: startIso, to: endIso, reason }];
  return gaps.map((gap, index) => (index === touching ? { ...gap, to: endIso } : gap));
}

// The sample of the event goes into the 1 h series: the window moves forward when the sample is
// past its end, and the sample goes in the point of its own instant, so the same sample twice (the
// event and a read that came after it) leaves one point. A sample older than the window is dropped.
export function appendSample(
  history: MetricsHistoryResponse,
  sample: MetricSample,
): MetricsHistoryResponse {
  const points = history.at.length;
  const first = history.at[0];
  if (first === undefined) return history;

  const step = history.stepSeconds * 1000;
  const bucket = Math.floor((Date.parse(sample.at) - first) / step);
  if (bucket < 0) return history;

  const shift = Math.max(0, bucket - (points - 1));
  const index = bucket - shift;
  const from = first + shift * step;
  const bucketStart = from + index * step;
  const bucketEnd = bucketStart + step;
  const oldTo = Date.parse(history.to);

  const next = Object.fromEntries(
    SERIES_KEYS.map((key) => [
      key,
      shift === 0 ? [...history[key]] : shiftSeries(history[key], shift),
    ]),
  ) as Record<(typeof SERIES_KEYS)[number], Series>;

  const running = sample.state === 'running';
  if (running) {
    next.cpu[index] = sample.cpu;
    next.memUsed[index] = sample.memUsed;
    next.memLimit[index] = sample.memLimit;
    next.netRx[index] = sample.netRx;
    next.netTx[index] = sample.netTx;
  }
  if (sample.diskUsed !== null) next.diskUsed[index] = sample.diskUsed;
  if (sample.diskTotal !== null) next.diskTotal[index] = sample.diskTotal;

  let gaps = cutAround(
    history.gaps.filter((gap) => Date.parse(gap.to) > from),
    bucketStart,
    bucketEnd,
    oldTo,
  ).map((gap) =>
    Date.parse(gap.from) < from ? { ...gap, from: new Date(from).toISOString() } : gap,
  );
  const reason = REASON_OF_STATE[sample.state];
  if (reason !== null && next.cpu[index] === null)
    gaps = addGap(gaps, reason, bucketStart, bucketEnd);

  return {
    ...history,
    ...next,
    from: new Date(from).toISOString(),
    to: new Date(from + points * step).toISOString(),
    at: history.at.map((_, position) => from + position * step),
    gaps: gaps.sort((a, b) => Date.parse(a.from) - Date.parse(b.from)),
  };
}
