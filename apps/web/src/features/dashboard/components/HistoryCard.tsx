import { lazy, Suspense, useId, useMemo, useState } from 'react';

import { HistoryChart } from '@/shared/ui/HistoryChart';
import {
  HISTORY_RANGES,
  METRIC_IDS,
  METRIC_LABELS,
  RANGE_LABELS,
  type HistoryRange,
  type MetricId,
} from '@/shared/ui/metrics';
import { Button } from '@/shared/ui/primitives/button';
import { Skeleton } from '@/shared/ui/primitives/skeleton';
import { SegmentedControl } from '@/shared/ui/SegmentedControl';

import { DASHBOARD_MOCK } from '../config';
import { isLive } from '../format';
import { useHistory } from '../hooks/useDashboard';
import { useMetricsHistory } from '../hooks/useMetrics';
import { chartModelOf } from '../metrics/chart-model';
import { summarizeHistory } from '../metrics/summary';
import type { DashboardSnapshot } from '../types';

// The chart and its library load after the card: the numbers of the Painel do not wait for them.
const MetricsChart = lazy(() => import('./MetricsChart'));

const METRIC_ITEMS = METRIC_IDS.map((id) => ({ value: id, label: METRIC_LABELS[id] }));
const RANGE_ITEMS = HISTORY_RANGES.map((id) => ({ value: id, label: RANGE_LABELS[id] }));

interface HistoryCardProps {
  snapshot?: DashboardSnapshot;
  metric: MetricId;
  onMetricChange: (metric: MetricId) => void;
}

// "Histórico": the chart of the picked metric over 1 h, 24 h or 7 days. The periods the server
// was off are quiet bands with their own label: no data there is normal, not an error.
export function HistoryCard(props: HistoryCardProps) {
  return DASHBOARD_MOCK ? <SampleHistoryCard {...props} /> : <LiveHistoryCard {...props} />;
}

function ChartLegend({ labels, dashedFrom }: { labels: string[]; dashedFrom: number }) {
  return (
    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted">
      {labels.map((label, index) => (
        <span key={label} className="flex items-center gap-1.5">
          <span
            aria-hidden
            className={
              index >= dashedFrom
                ? 'h-0 w-3 border-t-2 border-dashed border-mark-changed'
                : 'h-0.5 w-3 bg-text'
            }
          />
          {label}
        </span>
      ))}
      <span className="flex items-center gap-1.5">
        <span
          aria-hidden
          className="h-2.5 w-3 rounded-[2px] border border-border-hover bg-surface-sunken"
        />
        Servidor desligado ou sem dados (não é erro)
      </span>
    </div>
  );
}

// The history of the real server, from the API. It opens on the last hour, which the stream keeps
// up to date; the longer ranges are read again each step.
function LiveHistoryCard({ metric, onMetricChange }: HistoryCardProps) {
  const panelId = useId();
  const summaryId = useId();
  const [range, setRange] = useState<HistoryRange>('1h');
  const history = useMetricsHistory(range);
  const data = history.data;

  const model = useMemo(() => (data ? chartModelOf(data, metric) : undefined), [data, metric]);
  const summary = useMemo(
    () => (data ? summarizeHistory(data, metric, data.range) : ''),
    [data, metric],
  );

  return (
    <section
      aria-label="Histórico"
      className="rounded-lg border border-border bg-surface-2 p-(--dz-card-padding)"
    >
      <div className="flex items-center gap-3">
        <h2 className="text-sm font-semibold">Histórico</h2>
        <SegmentedControl
          semantics="tabs"
          label="Métrica"
          items={METRIC_ITEMS}
          value={metric}
          onChange={onMetricChange}
          panelId={panelId}
        />
        <SegmentedControl
          label="Período"
          items={RANGE_ITEMS}
          value={range}
          onChange={setRange}
          className="ml-auto"
        />
      </div>
      <div id={panelId} role="tabpanel" className="mt-3">
        {model && data ? (
          <>
            <Suspense fallback={<ChartLoading />}>
              <MetricsChart
                key={metric}
                model={model}
                range={data.range}
                label={`Histórico de ${METRIC_LABELS[metric]}`}
                describedBy={summaryId}
              />
            </Suspense>
            <p id={summaryId} className="sr-only">
              {summary}
            </p>
            <ChartLegend
              labels={model.lines.map((line) => line.label)}
              dashedFrom={model.lines.length > 1 ? 1 : model.lines.length}
            />
          </>
        ) : history.isError ? (
          <div role="alert" className="flex items-center gap-3 text-[12.5px] text-text-muted">
            Não foi possível carregar o histórico.
            <Button variant="ghost" size="sm" onClick={() => void history.refetch()}>
              Tentar de novo
            </Button>
          </div>
        ) : (
          <ChartLoading />
        )}
      </div>
    </section>
  );
}

function ChartLoading() {
  return (
    <div role="status">
      <Skeleton className="h-[150px] rounded-md" />
      <span className="sr-only">Carregando o histórico</span>
    </div>
  );
}

function SampleHistoryCard({ snapshot, metric, onMetricChange }: HistoryCardProps) {
  const panelId = useId();
  const [range, setRange] = useState<HistoryRange>('24h');
  const running = snapshot ? isLive(snapshot.status) : false;
  const history = useHistory({ metric, range }, running);

  return (
    <section
      aria-label="Histórico"
      className="rounded-lg border border-border bg-surface-2 p-(--dz-card-padding)"
    >
      <div className="flex items-center gap-3">
        <h2 className="text-sm font-semibold">Histórico</h2>
        <SegmentedControl
          semantics="tabs"
          label="Métrica"
          items={METRIC_ITEMS}
          value={metric}
          onChange={onMetricChange}
          panelId={panelId}
        />
        <SegmentedControl
          label="Período"
          items={RANGE_ITEMS}
          value={range}
          onChange={setRange}
          className="ml-auto"
        />
      </div>
      <div id={panelId} role="tabpanel" className="mt-3">
        {history.data ? (
          <HistoryChart
            metric={metric}
            range={range}
            series={history.data.series}
            gaps={history.data.gaps}
          />
        ) : (
          <Skeleton className="h-[150px] rounded-md" />
        )}
      </div>
    </section>
  );
}
