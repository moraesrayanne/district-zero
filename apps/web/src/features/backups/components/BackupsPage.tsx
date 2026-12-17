import { PageHeader } from '@/app/layout/PageHeader';
import { Banner } from '@/shared/ui/Banner';
import { EmptyState } from '@/shared/ui/EmptyState';
import { Button } from '@/shared/ui/primitives/button';
import { Skeleton } from '@/shared/ui/primitives/skeleton';

import { useBackups, useDiskUsage } from '../hooks/useBackups';

import { BackupsTable } from './BackupsTable';
import { CreateBackupButton } from './CreateBackupButton';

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

const HISTORY_NOTE = 'O histórico completo começa depois da próxima execução do backup.';

// The Backups screen (DZ Backups): the list of backups, with the failure of today on top. It
// shows what the API knows: the schedule and the disk of the server, not the retention nor the
// size of the repository, which live in the script and in restic.
export function BackupsPage() {
  const backups = useBackups();
  const disk = useDiskUsage();
  const { data } = backups;

  return (
    <>
      <PageHeader
        eyebrow="Automático todo dia às 03:00"
        title="Backups"
        actions={
          <>
            {data && <CreateBackupButton view={data} />}
            {disk.data && <p className="text-[12.5px] text-text-muted">Disco: {disk.data}</p>}
          </>
        }
        alerts={
          data?.failure && (
            <Banner
              tone="danger"
              title={data.failure.title}
              description={data.failure.description}
            />
          )
        }
      />
      {backups.isError && (
        <EmptyState
          title="Não foi possível carregar os backups"
          description="Não deu para ler a lista de backups agora. Tente de novo em instantes."
          actions={
            <Button
              variant="secondary"
              onClick={() => {
                void backups.refetch();
              }}
            >
              Tentar de novo
            </Button>
          }
        />
      )}
      {!data && !backups.isError && <TableSkeleton />}
      {data && data.backups.length === 0 && (
        <EmptyState
          title="Nenhum backup ainda"
          description={`O primeiro backup automático acontece às 03:00, no horário de Brasília. ${
            data.historyAvailable ? '' : HISTORY_NOTE
          }`.trim()}
        />
      )}
      {data && data.backups.length > 0 && (
        <>
          <BackupsTable backups={data.backups} />
          {!data.historyAvailable && (
            <p className="text-[12.5px] text-text-muted">{HISTORY_NOTE}</p>
          )}
          <p className="text-[12.5px] text-text-muted">
            Restaurar um backup chega numa próxima versão.
          </p>
        </>
      )}
    </>
  );
}
