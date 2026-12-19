import { useIsOperator } from '@/features/auth';
import { isApiError } from '@/shared/api/errors';
import { useNow } from '@/shared/hooks/useNow';
import { AutoShutdownCard, type AutoShutdownLayout } from '@/shared/ui/AutoShutdownCard';
import { Skeleton } from '@/shared/ui/primitives/skeleton';
import { toast } from '@/shared/ui/primitives/sonner';

import { DASHBOARD_MOCK } from '../config';
import { isLive } from '../format';
import type { AutoShutdownChange, DashboardSnapshot } from '../types';

import { cardStateOf } from './card-model';
import { useAutoShutdown, useSetAutoShutdown } from './hooks';

// The countdown is worked out in the browser, so the minute on screen follows the clock without a
// request: twice a minute is enough for a number that changes once a minute.
const COUNTDOWN_REFRESH_MS = 30_000;

interface AutoShutdownSectionProps {
  layout: AutoShutdownLayout;
  snapshot: DashboardSnapshot;
}

function SectionSkeleton({ layout }: { layout: AutoShutdownLayout }) {
  if (layout === 'line') return <Skeleton className="h-4 w-56" />;
  return (
    <div
      data-slot="auto-shutdown"
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface-2 p-(--dz-card-padding)"
    >
      <p role="status" className="sr-only">
        Carregando o desligamento automático
      </p>
      <Skeleton className="h-3 w-36" />
      <Skeleton className="h-4 w-44" />
      <Skeleton className="h-3 w-52" />
      <Skeleton className="mt-auto h-8 w-40" />
    </div>
  );
}

// The automatic shutdown of the Painel (E13-06). The real server brings it from the API; the sample
// mode keeps the old simulation, counted by the sample snapshot.
export function AutoShutdownSection({ layout, snapshot }: AutoShutdownSectionProps) {
  const query = useAutoShutdown();
  const save = useSetAutoShutdown();
  const now = useNow(COUNTDOWN_REFRESH_MS);
  const readOnly = useIsOperator();

  const change = (next: AutoShutdownChange) =>
    save.mutate(next, {
      onError: (error) => {
        // A refused value is told in the field; the rest has no field to show it.
        if (isApiError(error) && error.code === 'AUTO_SHUTDOWN_INVALID') return;
        toast.error(
          isApiError(error) ? error.message : 'Não foi possível salvar o desligamento automático.',
        );
      },
    });
  const handlers = {
    onEnabledChange: (enabled: boolean) => change({ enabled }),
    onMinutesChange: (minutes: number) => change({ minutes }),
  };

  if (DASHBOARD_MOCK) {
    const { autoShutdown, status, players } = snapshot;
    return (
      <AutoShutdownCard
        layout={layout}
        enabled={autoShutdown.enabled}
        minutes={autoShutdown.minutes}
        remainingMin={status === 'on' ? (autoShutdown.remainingMin ?? undefined) : undefined}
        countdownStartedAt={autoShutdown.countdownStartedAt ?? undefined}
        playersOnline={isLive(status) ? players.length : 0}
        readOnly={readOnly}
        {...handlers}
      />
    );
  }

  if (!query.data) {
    if (!query.isError) return <SectionSkeleton layout={layout} />;
    return (
      <AutoShutdownCard
        layout={layout}
        unavailable
        readOnly={readOnly}
        enabled={false}
        minutes={0}
        playersOnline={0}
      />
    );
  }

  const refused =
    isApiError(save.error) && save.error.code === 'AUTO_SHUTDOWN_INVALID'
      ? save.error.message
      : undefined;

  return (
    <AutoShutdownCard
      layout={layout}
      {...cardStateOf(query.data, query.dataUpdatedAt, now, snapshot.players.length)}
      readOnly={readOnly}
      minutesError={refused}
      {...handlers}
    />
  );
}
