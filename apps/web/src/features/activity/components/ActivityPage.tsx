import { lazy, Suspense, useState } from 'react';

import { PageHeader } from '@/app/layout/PageHeader';
import { EmptyState } from '@/shared/ui/EmptyState';
import { NavIcon } from '@/shared/ui/icons';
import { Skeleton } from '@/shared/ui/primitives/skeleton';

import { useActivity } from '../hooks/useActivity';
import type { ActivityFilter } from '../types';

import { ActivityFilters } from './ActivityFilters';
import { ActivityItem } from './ActivityItem';

// The picker of sample states is for development: the condition stays inline, so the build drops
// the import (and the scenarios) in production.
const ScenarioPicker = import.meta.env.DEV ? lazy(() => import('../dev/ScenarioPicker')) : null;

const EVERYTHING: ActivityFilter = { author: 'all', kinds: [] };

function TimelineSkeleton() {
  return (
    <div role="status" aria-label="Carregando a atividade" className="flex flex-col">
      <Skeleton className="mt-2 mb-3 h-3.5 w-40" />
      {[0, 1, 2, 3].map((row) => (
        <div key={row} className="flex items-start gap-3 border-b border-hover py-3">
          <Skeleton className="mt-1.5 h-3.5 w-[52px]" />
          <Skeleton className="size-[30px] rounded-full" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-3.5 w-3/5" />
            <Skeleton className="h-3 w-2/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

// The Atividade screen (DZ Atividade): who did what on the server, by day, with filters.
// Whether the data is the sample or the real server is not its business.
export function ActivityPage() {
  const [filter, setFilter] = useState(EVERYTHING);
  const activity = useActivity(filter);
  const { data } = activity;
  const noneYet = data?.total === 0;

  return (
    <>
      <PageHeader eyebrow="Quem fez o quê no servidor" title="Atividade" />
      <div className="flex max-w-[900px] flex-col gap-(--dz-gap)">
        {data && <ActivityFilters filter={filter} authors={data.authors} onChange={setFilter} />}

        {activity.isError && (
          <EmptyState
            title="Não foi possível carregar a atividade"
            description="Não deu para ler o histórico agora. Tente de novo em instantes."
          />
        )}
        {!data && !activity.isError && <TimelineSkeleton />}
        {data && data.days.length === 0 && (
          <EmptyState
            icon={<NavIcon name="atividade" strokeWidth={1.4} />}
            title={noneYet ? 'Nenhuma atividade ainda' : 'Nada com esses filtros'}
            description={
              noneYet
                ? 'Quando alguém ligar o servidor, instalar um mod ou mudar uma opção, aparece aqui. Ações automáticas aparecem como Sistema.'
                : 'Tente outro autor ou tipo, ou aumente o período.'
            }
          />
        )}
        {data?.days.map((day) => (
          <section key={day.label}>
            <h2 className="mt-2 mb-1.5 text-[13px] font-semibold text-text-muted">{day.label}</h2>
            <ol>
              {day.entries.map((entry) => (
                <ActivityItem key={entry.id} entry={entry} />
              ))}
            </ol>
          </section>
        ))}
      </div>
      {ScenarioPicker && (
        <Suspense fallback={null}>
          <ScenarioPicker />
        </Suspense>
      )}
    </>
  );
}
