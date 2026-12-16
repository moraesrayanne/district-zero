import type { InstalledMod } from '@dz/shared';

import { isApiError } from '@/shared/api/errors';
import { EmptyState } from '@/shared/ui/EmptyState';
import { Button } from '@/shared/ui/primitives/button';
import { Skeleton } from '@/shared/ui/primitives/skeleton';

import { useInstalledMods } from '../hooks/useInstalledMods';

import { ModCard } from './ModCard';

interface InstalledTabProps {
  onRemove: (mod: InstalledMod) => void;
  onOpen: (mod: InstalledMod) => void;
  // The empty list leads to the other tab.
  onBrowseWorkshop: () => void;
}

function Loading() {
  return (
    <div role="status" className="flex flex-col gap-3">
      <span className="sr-only">Carregando mods instalados</span>
      <Skeleton className="h-5 w-72" />
      <Skeleton className="h-64 rounded-lg" />
    </div>
  );
}

// The mods of the district.ini, joined with what the Workshop folder and the mod.info say.
export function InstalledTab({ onRemove, onOpen, onBrowseWorkshop }: InstalledTabProps) {
  const installed = useInstalledMods();

  if (installed.isPending) return <Loading />;

  if (installed.isError) {
    return (
      <EmptyState
        title="Não foi possível carregar os mods instalados"
        description={
          isApiError(installed.error)
            ? installed.error.message
            : 'Não deu para ler a lista de mods agora. Tente de novo em instantes.'
        }
        actions={
          <Button
            variant="secondary"
            onClick={() => {
              void installed.refetch();
            }}
          >
            Tentar de novo
          </Button>
        }
      />
    );
  }

  const { items, withoutItem, warnings } = installed.data;
  if (items.length === 0 && withoutItem.length === 0) {
    return (
      <EmptyState
        title="Nenhum mod instalado"
        description="O servidor roda só com o jogo base. Procure um mod na Workshop para instalar."
        actions={<Button onClick={onBrowseWorkshop}>Procurar na Workshop</Button>}
      />
    );
  }

  const loaded = items.filter((mod) => mod.status === 'loaded').length;

  return (
    <div className="flex flex-col gap-(--dz-gap)">
      {items.length > 0 && (
        <>
          <p className="text-[13px] text-text-muted">
            {items.length === 1 ? '1 mod' : `${items.length} mods`} · {loaded}{' '}
            {loaded === 1 ? 'carregou' : 'carregaram'} na última conferência
          </p>
          <ul
            aria-label="Mods instalados"
            className="overflow-hidden rounded-lg border border-border bg-surface-2"
          >
            {items.map((mod) => (
              <ModCard
                key={mod.workshopId}
                mod={mod}
                warnings={warnings.filter((warning) => warning.workshopId === mod.workshopId)}
                onRemove={onRemove}
                onOpen={onOpen}
              />
            ))}
          </ul>
        </>
      )}
      {withoutItem.length > 0 && (
        <section aria-labelledby="without-item" className="flex flex-col gap-2">
          <h2 id="without-item" className="text-sm font-semibold">
            Sem item da Workshop
          </h2>
          <p className="text-[13px] leading-normal text-text-muted">
            Estes Mod IDs estão na lista do servidor, mas não pertencem a nenhum item baixado da
            Workshop. O painel não remove esses mods: a remoção é feita por SSH, editando a lista de
            mods do servidor.
          </p>
          <ul
            aria-label="Mod IDs sem item da Workshop"
            className="flex flex-wrap gap-1.5 font-mono text-xs"
          >
            {withoutItem.map((modId) => (
              <li key={modId} className="rounded-[5px] bg-surface-3 px-[7px] py-0.5">
                {modId}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
