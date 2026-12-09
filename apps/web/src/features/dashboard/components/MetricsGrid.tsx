import { MetricCard } from '@/shared/ui/MetricCard';
import { METRIC_LABELS, METRIC_IDS, type MetricId } from '@/shared/ui/metrics';
import { cn } from '@/shared/utils/cn';

import { DASHBOARD_MOCK } from '../config';
import { isLive, metricViews, type PanelLayout } from '../format';
import type { DashboardSnapshot } from '../types';

interface MetricsGridProps {
  snapshot?: DashboardSnapshot;
  layout: PanelLayout;
  // The metric the history shows; on a computer a card picks it.
  selected?: MetricId;
  onSelect?: (metric: MetricId) => void;
}

// The four measurements. The disk is read with the server off too, so it never goes idle.
export function MetricsGrid({ snapshot, layout, selected, onSelect }: MetricsGridProps) {
  const mobile = layout === 'mobile';
  const views = snapshot ? metricViews(snapshot.metrics) : undefined;
  const live = snapshot ? isLive(snapshot.status) : false;

  return (
    <div
      role="group"
      aria-label="Uso do servidor"
      className={cn('grid gap-(--dz-gap)', mobile ? 'grid-cols-2 gap-2.5' : 'grid-cols-4')}
    >
      {METRIC_IDS.map((id) => {
        const view = views?.find((candidate) => candidate.id === id);
        const measured = DASHBOARD_MOCK && (live || id === 'disk');
        // The real measurements (E6) do not exist yet: the sample's numbers never reach the screen.
        const shown = DASHBOARD_MOCK ? view : undefined;
        return (
          <MetricCard
            key={id}
            size={mobile ? 'sm' : 'md'}
            label={METRIC_LABELS[id]}
            loading={!view}
            value={shown && measured ? shown.value : '—'}
            unit={shown && measured ? shown.unit : ''}
            caption={mobile ? undefined : shown?.caption}
            sparkline={shown?.sparkline}
            idle={DASHBOARD_MOCK && !measured}
            selected={!mobile && selected === id}
            onSelect={mobile || !onSelect ? undefined : () => onSelect(id)}
          />
        );
      })}
    </div>
  );
}
