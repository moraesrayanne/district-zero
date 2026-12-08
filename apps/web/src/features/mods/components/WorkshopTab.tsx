import { useDeferredValue, type ReactNode } from 'react';

import { CloudOffIcon, PlusIcon } from '@/shared/ui/icons';
import { EmptyState } from '@/shared/ui/EmptyState';
import { Pagination } from '@/shared/ui/Pagination';
import { Button } from '@/shared/ui/primitives/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/primitives/select';
import { SearchField } from '@/shared/ui/SearchField';
import { SegmentedControl, type SegmentedItem } from '@/shared/ui/SegmentedControl';
import { Skeleton } from '@/shared/ui/primitives/skeleton';
import { formatTime } from '@/shared/utils/datetime';

import { SteamUnavailableError } from '../errors';
import { useWorkshop } from '../hooks/useMods';
import type { WorkshopMod, WorkshopQuery, WorkshopSort } from '../types';

import { WorkshopCard } from './WorkshopCard';

const SORTS: readonly SegmentedItem<WorkshopSort>[] = [
  { value: 'hot', label: 'Em alta' },
  { value: 'subscribers', label: 'Mais inscritos' },
  { value: 'recent', label: 'Mais recentes' },
  { value: 'updated', label: 'Atualizados' },
];

const PER_PAGE_OPTIONS = [12, 24, 48];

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
  query: WorkshopQuery;
  onQueryChange: (change: Partial<WorkshopQuery>) => void;
  installedNames: ReadonlySet<string>;
  onInstall: (mod: WorkshopMod) => void;
  onInstallById: () => void;
  onShowInstalled: () => void;
}

export function WorkshopTab({
  query,
  onQueryChange,
  installedNames,
  onInstall,
  onInstallById,
  onShowInstalled,
}: WorkshopTabProps) {
  // The search runs a moment after the typing, not on every key.
  const searchText = useDeferredValue(query.text);
  const workshop = useWorkshop({ ...query, text: searchText });
  const steamError = workshop.error instanceof SteamUnavailableError ? workshop.error : null;
  const results = workshop.data;

  let body: ReactNode;
  if (steamError) {
    body = (
      <EmptyState
        icon={<CloudOffIcon />}
        title="A Steam Workshop não está respondendo"
        description="A busca de mods volta quando a Steam responder. Enquanto isso, dá para instalar por ID e gerenciar os mods instalados normalmente."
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
        footnote={`Última tentativa às ${formatTime(steamError.at)} · tempo esgotado após ${steamError.timeoutSeconds} s`}
        className="gap-3"
      />
    );
  } else if (workshop.isError) {
    body = (
      <EmptyState
        title="Não foi possível carregar os mods"
        description="Não deu para ler a Workshop agora. Tente de novo em instantes."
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
        title={`Nenhum mod encontrado para "${searchText}"`}
        description="Tente um nome mais curto ou em inglês, como aparece na Steam. Se você já tem o link do mod, use Instalar por ID."
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                onQueryChange({ text: '' });
              }}
            >
              Limpar busca
            </Button>
            <Button onClick={onInstallById} iconStart={<PlusIcon />}>
              Instalar por ID
            </Button>
          </>
        }
      />
    );
  } else {
    body = (
      <>
        <ul className={GRID} aria-label="Mods da Workshop">
          {results.items.map((mod) => (
            <li key={mod.workshopId}>
              <WorkshopCard
                mod={mod}
                installed={installedNames.has(mod.name)}
                onInstall={onInstall}
              />
            </li>
          ))}
        </ul>
        <Pagination
          page={query.page}
          perPage={query.perPage}
          total={results.total}
          onPageChange={(page) => {
            onQueryChange({ page });
          }}
        />
      </>
    );
  }

  return (
    <div className="flex flex-col gap-(--dz-gap)">
      <div className="flex flex-wrap items-center gap-2.5">
        <SearchField
          aria-label="Buscar mods por nome"
          placeholder="Buscar por nome"
          value={query.text}
          disabled={steamError !== null}
          onChange={(event) => {
            onQueryChange({ text: event.target.value, page: 1 });
          }}
          wrapperClassName="min-w-[260px]"
        />
        <SegmentedControl
          label="Ordenar por"
          items={SORTS}
          value={query.sort}
          onChange={(sort) => {
            onQueryChange({ sort, page: 1 });
          }}
          itemClassName="px-[11px] py-1.5 text-[12.5px]"
        />
        <div className="flex items-center gap-2 text-[12.5px] text-text-muted">
          <span aria-hidden>Por página</span>
          <Select
            value={String(query.perPage)}
            onValueChange={(value) => {
              onQueryChange({ perPage: Number(value), page: 1 });
            }}
          >
            <SelectTrigger
              aria-label="Por página"
              className="w-auto gap-2 rounded-sm px-2.5 py-[7px] font-mono text-[13px] font-medium"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PER_PAGE_OPTIONS.map((option) => (
                <SelectItem key={option} value={String(option)}>
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      {body}
    </div>
  );
}
