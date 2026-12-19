import { ClockIcon, PowerIcon } from '@/shared/ui/icons';
import { MetricCard } from '@/shared/ui/MetricCard';
import { METRIC_LABELS, METRIC_IDS, type MetricId } from '@/shared/ui/metrics';
import { cn } from '@/shared/utils/cn';

import { DASHBOARD_MOCK } from '../config';
import { isLive, metricViews, type PanelLayout } from '../format';
import { useCurrentMetrics, useMetricsHistory, useNow } from '../hooks/useMetrics';
import { cardStateOf, type CardState } from '../metrics/cards';
import { sparklineOf } from '../metrics/chart-model';
import type { DashboardSnapshot } from '../types';

interface MetricsGridProps {
  snapshot?: DashboardSnapshot;
  layout: PanelLayout;
  // The metric the history shows; on a computer a card picks it.
  selected?: MetricId;
  onSelect?: (metric: MetricId) => void;
}

const CHECK_MS = 5_000;

function Grid({
  layout,
  children,
}: Pick<MetricsGridProps, 'layout'> & { children: React.ReactNode }) {
  return (
    <div
      role="group"
      aria-label="Uso do servidor"
      className={cn(
        'grid gap-(--dz-gap)',
        layout === 'mobile' ? 'grid-cols-2 gap-2.5' : 'grid-cols-4',
      )}
    >
      {children}
    </div>
  );
}

// The four measurements. The sample mode draws the numbers of the design; the real one reads the
// latest sample of the server, and never shows a number it did not measure.
export function MetricsGrid(props: MetricsGridProps) {
  return DASHBOARD_MOCK ? <SampleMetricsGrid {...props} /> : <LiveMetricsGrid {...props} />;
}

// The disk is read with the server off too, so it never goes idle.
function SampleMetricsGrid({ snapshot, layout, selected, onSelect }: MetricsGridProps) {
  const mobile = layout === 'mobile';
  const views = snapshot ? metricViews(snapshot.metrics) : undefined;
  const live = snapshot ? isLive(snapshot.status) : false;

  return (
    <Grid layout={layout}>
      {METRIC_IDS.map((id) => {
        const view = views?.find((candidate) => candidate.id === id);
        const measured = live || id === 'disk';
        return (
          <MetricCard
            key={id}
            size={mobile ? 'sm' : 'md'}
            label={METRIC_LABELS[id]}
            loading={!view}
            value={view && measured ? view.value : '—'}
            unit={view && measured ? view.unit : ''}
            caption={mobile ? undefined : view?.caption}
            sparkline={view?.sparkline}
            idle={!measured}
            selected={!mobile && selected === id}
            onSelect={mobile || !onSelect ? undefined : () => onSelect(id)}
          />
        );
      })}
    </Grid>
  );
}

function noteOf(state: CardState) {
  if (state.kind === 'off') return { icon: <PowerIcon size={13} />, text: 'Servidor desligado' };
  if (state.kind === 'stale') return { icon: <ClockIcon size={13} />, text: 'Sem atualização' };
  return undefined;
}

function LiveMetricsGrid({ layout, selected, onSelect }: MetricsGridProps) {
  const mobile = layout === 'mobile';
  const current = useCurrentMetrics();
  // The line of each card is the last hour; the chart asks for the same series, so it is one read.
  const history = useMetricsHistory('1h');
  const now = useNow(CHECK_MS);
  // A read that failed is "no recent sample", not an endless skeleton.
  const sample = current.isError ? null : current.data;

  return (
    <Grid layout={layout}>
      {METRIC_IDS.map((id) => {
        const state = cardStateOf(id, sample, now);
        const shown = state.kind === 'value' ? state : undefined;
        const line = shown && history.data ? sparklineOf(history.data, id) : [];
        return (
          <MetricCard
            key={id}
            size={mobile ? 'sm' : 'md'}
            label={METRIC_LABELS[id]}
            loading={state.kind === 'loading'}
            value={shown?.value ?? '—'}
            unit={shown?.unit ?? ''}
            caption={mobile ? undefined : shown?.caption}
            sparkline={line.length > 0 ? line : undefined}
            note={noteOf(state)}
            selected={!mobile && selected === id}
            onSelect={mobile || !onSelect ? undefined : () => onSelect(id)}
          />
        );
      })}
    </Grid>
  );
}
