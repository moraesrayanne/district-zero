import { LockIcon } from '@/shared/ui/icons';
import { ModTile } from '@/shared/ui/ModTile';
import { Button } from '@/shared/ui/primitives/button';
import { Skeleton } from '@/shared/ui/primitives/skeleton';

import { useModsActions, useModsOverview } from '../hooks/useMods';
import type { InstalledMod } from '../types';

import { ModStatus } from './ModStatus';

const COLUMNS = 'grid grid-cols-[44px_minmax(0,1.5fr)_minmax(0,1.5fr)_minmax(0,1fr)_150px] gap-4';

function InstalledRow({
  mod,
  onRemove,
}: {
  mod: InstalledMod;
  onRemove: (mod: InstalledMod) => void;
}) {
  return (
    <div
      role="row"
      className={`${COLUMNS} items-center border-b border-divider px-4 py-3 last:border-b-0 [[data-density=compact]_&]:py-2`}
    >
      <div role="cell">
        <ModTile abbr={mod.abbr} size="row" />
      </div>
      <div role="cell" className="min-w-0">
        <p className="text-sm font-medium">{mod.name}</p>
        <p className="flex gap-2 font-mono text-xs text-text-muted">
          <span>{mod.workshopId}</span>
          {mod.note && <span className="font-sans text-text-dim">{mod.note}</span>}
        </p>
      </div>
      <div role="cell" className="flex flex-wrap gap-1 font-mono text-xs">
        {mod.modIds.map((id) => (
          <span key={id} className="rounded-[5px] bg-surface-3 px-[7px] py-0.5">
            {id}
          </span>
        ))}
      </div>
      <div role="cell">
        <ModStatus status={mod.status} />
      </div>
      <div role="cell" className="justify-self-end">
        {mod.mapInUse ? (
          <button
            type="button"
            aria-label={`Mapa em uso: ${mod.name} não pode ser removido`}
            onClick={() => {
              onRemove(mod);
            }}
            className="flex cursor-pointer items-center gap-1.5 rounded-sm px-2 py-1.5 text-[12.5px] font-medium text-text-muted hover:text-text"
          >
            <LockIcon size={12} />
            Mapa em uso
          </button>
        ) : (
          <button
            type="button"
            aria-label={`Remover ${mod.name}`}
            onClick={() => {
              onRemove(mod);
            }}
            className="cursor-pointer rounded-sm px-2.5 py-1.5 text-[13px] font-medium text-state-fault-fg hover:bg-danger/10"
          >
            Remover
          </button>
        )}
      </div>
    </div>
  );
}

export function InstalledTab({ onRemove }: { onRemove: (mod: InstalledMod) => void }) {
  const overview = useModsOverview();
  const { checkUpdates } = useModsActions();
  const installed = overview.data?.installed;

  if (!installed) {
    return (
      <div role="status" className="flex flex-col gap-3">
        <span className="sr-only">Carregando mods instalados</span>
        <Skeleton className="h-5 w-72" />
        <Skeleton className="h-64 rounded-lg" />
      </div>
    );
  }

  const loaded = installed.filter((mod) => mod.status === 'loaded').length;
  const checked = checkUpdates.isSuccess;

  return (
    <div className="flex flex-col gap-(--dz-gap)">
      <div className="flex items-center gap-3">
        <span className="text-[13px] text-text-muted">
          {installed.length} mods · {loaded} carregaram na última vez que o jogo ligou
        </span>
        <Button
          variant="secondary"
          className="ml-auto px-3 py-[7px]"
          loading={checkUpdates.isPending}
          onClick={() => {
            checkUpdates.mutate();
          }}
        >
          {checkUpdates.isPending
            ? 'Verificando…'
            : checked
              ? 'Tudo atualizado'
              : 'Verificar atualizações'}
        </Button>
      </div>
      <div
        role="table"
        aria-label="Mods instalados"
        className="overflow-hidden rounded-lg border border-border bg-surface-2"
      >
        <div role="rowgroup">
          <div
            role="row"
            className={`${COLUMNS} border-b border-border px-4 py-2.5 text-xs font-medium text-text-muted`}
          >
            <span role="columnheader" aria-label="Imagem" />
            <span role="columnheader">Mod</span>
            <span role="columnheader">Mod IDs</span>
            <span role="columnheader">Situação</span>
            <span role="columnheader" aria-label="Ações" />
          </div>
        </div>
        <div role="rowgroup">
          {installed.map((mod) => (
            <InstalledRow key={mod.workshopId} mod={mod} onRemove={onRemove} />
          ))}
        </div>
      </div>
    </div>
  );
}
