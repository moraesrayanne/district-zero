import { useId, useState } from 'react';

import { HistoryChart } from '@/shared/ui/HistoryChart';
import {
  HISTORY_RANGES,
  METRIC_IDS,
  METRIC_LABELS,
  RANGE_LABELS,
  type HistoryRange,
  type MetricId,
} from '@/shared/ui/metrics';
import { Skeleton } from '@/shared/ui/primitives/skeleton';
import { SegmentedControl } from '@/shared/ui/SegmentedControl';

import { DASHBOARD_MOCK } from '../config';
import { isLive } from '../format';
import { useHistory } from '../hooks/useDashboard';
import type { DashboardSnapshot } from '../types';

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
  return DASHBOARD_MOCK ? <SampleHistoryCard {...props} /> : <HistoryNotReady />;
}

// The history needs the measurements (E6), which do not exist yet: the card says so and draws
// nothing, so no chart and no band of the sample is taken for the real server.
function HistoryNotReady() {
  return (
    <section
      aria-label="Histórico"
      className="rounded-lg border border-border bg-surface-2 p-(--dz-card-padding)"
    >
      <div className="flex items-center gap-3">
        <h2 className="text-sm font-semibold">Histórico</h2>
        <span className="ml-auto text-[11.5px] text-text-faint">Em breve</span>
      </div>
      <p className="mt-3 text-[12.5px] text-text-muted">
        O histórico de uso do servidor ainda não está disponível.
      </p>
    </section>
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
