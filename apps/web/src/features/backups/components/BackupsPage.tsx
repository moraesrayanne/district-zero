import { lazy, Suspense } from 'react';

import { PageHeader } from '@/app/layout/PageHeader';
import { Banner } from '@/shared/ui/Banner';
import { EmptyState } from '@/shared/ui/EmptyState';
import { Button } from '@/shared/ui/primitives/button';
import { Skeleton } from '@/shared/ui/primitives/skeleton';

import { useBackupsOverview } from '../hooks/useBackups';

import { BackupsTable } from './BackupsTable';

// The picker of sample states is for development: the condition stays inline, so the build drops
// the import (and the scenarios) in production.
const ScenarioPicker = import.meta.env.DEV ? lazy(() => import('../dev/ScenarioPicker')) : null;

function TableSkeleton() {
  return (
    <div
      role="status"
      aria-label="Carregando os backups"
      className="overflow-hidden rounded-lg border border-border bg-surface-2"
    >
      {[0, 1, 2, 3, 4, 5].map((row) => (
        <div key={row} className="border-b border-divider px-[18px] py-[13px]">
          <Skeleton className="h-4 w-2/3" />
        </div>
      ))}
    </div>
  );
}

// The Backups screen (DZ Backups): the list of backups, with the failure of today on top.
// Whether the data is the sample or the real server is not its business.
export function BackupsPage() {
  const overview = useBackupsOverview();
  const { data } = overview;

  return (
    <>
      <PageHeader
        eyebrow={data?.schedule ?? 'Backups do servidor'}
        title="Backups"
        actions={data && <p className="text-[12.5px] text-text-muted">{data.disk}</p>}
        alerts={
          data?.failureNotice && (
            <Banner
              tone="danger"
              title="O backup de hoje falhou"
              description={data.failureNotice}
            />
          )
        }
      />
      {overview.isError && (
        <EmptyState
          title="Não foi possível carregar os backups"
          description="Não deu para ler a lista de backups agora. Tente de novo em instantes."
          actions={
            <Button
              variant="secondary"
              onClick={() => {
                void overview.refetch();
              }}
            >
              Tentar de novo
            </Button>
          }
        />
      )}
      {!data && !overview.isError && <TableSkeleton />}
      {data && data.backups.length === 0 && (
        <EmptyState
          title="Nenhum backup ainda"
          description="O primeiro backup automático acontece hoje às 03:00."
        />
      )}
      {data && data.backups.length > 0 && (
        <>
          <BackupsTable backups={data.backups} />
          <p className="text-[12.5px] text-text-muted">
            Restaurar um backup e criar backups manuais chegam numa próxima versão.
          </p>
        </>
      )}
      {ScenarioPicker && (
        <Suspense fallback={null}>
          <ScenarioPicker />
        </Suspense>
      )}
    </>
  );
}
