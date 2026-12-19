import type { WorkshopItemSummary } from '@dz/shared';
import { useEffect, useRef, type ReactNode } from 'react';

import { useIsOperator } from '@/features/auth';
import { CloudOffIcon } from '@/shared/ui/icons';
import { EmptyState } from '@/shared/ui/EmptyState';
import { Pagination } from '@/shared/ui/Pagination';
import { Button } from '@/shared/ui/primitives/button';
import { Skeleton } from '@/shared/ui/primitives/skeleton';
import { isApiError } from '@/shared/api/errors';

import { useInstalledMods } from '../hooks/useInstalledMods';
import { useWorkshopSearch } from '../hooks/useWorkshopSearch';
import { useWorkshopSearchParams } from '../hooks/useWorkshopSearchParams';

import { InstallByIdField } from './InstallByIdField';
import { WorkshopResultCard, type InstalledState } from './WorkshopResultCard';
import { WorkshopSearch } from './WorkshopSearch';

const GRID = 'grid grid-cols-4 gap-3.5';

function WorkshopSkeleton() {
  return (
    <div role="status" className={GRID}>
      <span className="sr-only">Carregando mods</span>
      {Array.from({ length: 8 }, (_, index) => (
        <div
          key={index}
          aria-hidden
          className="overflow-hidden rounded-lg border border-border bg-surface-2"
        >
          <Skeleton className="aspect-video rounded-none" />
          <div className="flex flex-col gap-2 px-3.5 py-3">
            <Skeleton className="h-3.5 w-[70%]" />
            <Skeleton className="h-2.5 w-1/2" />
            <Skeleton className="h-7" />
          </div>
        </div>
      ))}
    </div>
  );
}

interface WorkshopTabProps {
  onInstall: (workshopId: string) => void;
  onOpen: (item: WorkshopItemSummary) => void;
  onShowInstalled: () => void;
}

// The Workshop: search, order and page in the address, the mods as cards, and the way in by ID.
export function WorkshopTab({ onInstall, onOpen, onShowInstalled }: WorkshopTabProps) {
  const { query, change } = useWorkshopSearchParams();
  const readOnly = useIsOperator();
  const workshop = useWorkshopSearch(query);
  const installed = useInstalledMods();
  const idFieldRef = useRef<HTMLInputElement>(null);
  const results = workshop.data;
  const lastPage = results ? Math.max(1, Math.ceil(results.total / query.perPage)) : null;

  // An address with a page past the end shows the last one that exists.
  useEffect(() => {
    if (workshop.isPlaceholderData || lastPage === null || query.page <= lastPage) return;
    change({ page: lastPage }, { replace: true });
  }, [workshop.isPlaceholderData, lastPage, query.page, change]);

  const stateOf = new Map<string, InstalledState>(
    (installed.data?.items ?? []).map((mod) => [
      mod.workshopId,
      mod.pending === 'install' ? 'pending_install' : 'installed',
    ]),
  );
  const steamDown = isApiError(workshop.error) && workshop.error.code === 'STEAM_UNAVAILABLE';

  let body: ReactNode;
  if (steamDown) {
    body = (
      <EmptyState
        icon={<CloudOffIcon />}
        title="A Steam não respondeu. Tente de novo em instantes."
        description="A busca de mods volta quando a Steam responder. Enquanto isso, dá para instalar pelo Workshop ID e gerenciar os mods instalados normalmente."
        actions={
          <>
            <Button
              loading={workshop.isFetching}
              onClick={() => {
                void workshop.refetch();
              }}
            >
              Tentar de novo
            </Button>
            <Button variant="secondary" onClick={onShowInstalled}>
              Ver instalados
            </Button>
          </>
        }
        className="gap-3"
      />
    );
  } else if (workshop.isError) {
    body = (
      <EmptyState
        title="Não foi possível carregar os mods"
        description={
          isApiError(workshop.error)
            ? workshop.error.message
            : 'Não deu para ler a Workshop agora. Tente de novo em instantes.'
        }
        actions={
          <Button
            variant="secondary"
            onClick={() => {
              void workshop.refetch();
            }}
          >
            Tentar de novo
          </Button>
        }
      />
    );
  } else if (!results) {
    body = <WorkshopSkeleton />;
  } else if (results.items.length === 0) {
    body = (
      <EmptyState
        title={query.q ? `Nenhum mod encontrado para "${query.q}"` : 'Nenhum mod encontrado'}
        description={
          readOnly
            ? 'Tente um nome mais curto ou em inglês, como aparece na Steam.'
            : 'Tente um nome mais curto ou em inglês, como aparece na Steam. Se você já tem o número ou o link do mod, use o campo Instalar pelo Workshop ID.'
        }
        actions={
          <>
            {query.q && (
              <Button
                variant="secondary"
                onClick={() => {
                  change({ q: '' });
                }}
              >
                Limpar busca
              </Button>
            )}
            {!readOnly && (
              <Button
                onClick={() => {
                  idFieldRef.current?.focus();
                }}
              >
                Instalar pelo Workshop ID
              </Button>
            )}
          </>
        }
      />
    );
  } else {
    body = (
      <>
        <ul className={GRID} aria-label="Mods da Workshop" aria-busy={workshop.isPlaceholderData}>
          {results.items.map((item) => (
            <li key={item.workshopId}>
              <WorkshopResultCard
                item={item}
                installed={stateOf.get(item.workshopId) ?? null}
                onInstall={onInstall}
                onOpen={onOpen}
              />
            </li>
          ))}
        </ul>
        <Pagination
          page={Math.min(query.page, lastPage ?? 1)}
          perPage={query.perPage}
          total={results.total}
          onPageChange={(page) => {
            change({ page });
          }}
        />
      </>
    );
  }

  return (
    <div className="flex flex-col gap-(--dz-gap)">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <WorkshopSearch query={query} onChange={change} />
        {!readOnly && <InstallByIdField inputRef={idFieldRef} onInstall={onInstall} />}
      </div>
      {body}
    </div>
  );
}
