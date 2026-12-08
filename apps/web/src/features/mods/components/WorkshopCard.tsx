import { Button } from '@/shared/ui/primitives/button';
import { CheckIcon, ExternalLinkIcon } from '@/shared/ui/icons';

import type { WorkshopMod } from '../types';

interface WorkshopCardProps {
  mod: WorkshopMod;
  installed: boolean;
  onInstall: (mod: WorkshopMod) => void;
}

export function WorkshopCard({ mod, installed, onInstall }: WorkshopCardProps) {
  return (
    <article className="flex h-full flex-col overflow-hidden rounded-lg border border-border bg-surface-2">
      <div
        aria-hidden
        className="grid aspect-video place-items-center border-b border-border bg-[repeating-linear-gradient(-45deg,var(--dz-hover)_0_8px,var(--dz-hatch-card)_8px_16px)] font-mono text-xl font-semibold text-text-subtle"
      >
        {mod.abbr}
      </div>
      <div className="flex flex-1 flex-col gap-1.5 px-3.5 py-3">
        <h2 className="text-sm leading-[1.3] font-semibold">{mod.name}</h2>
        <p className="text-xs text-text-muted">
          {mod.subscribers} inscritos · atualizado {mod.updated}
        </p>
        <p className="line-clamp-2 text-[12.5px] leading-[1.45] text-text-dim">{mod.description}</p>
        <div className="mt-auto flex items-center gap-2 pt-2">
          {installed ? (
            <span className="inline-flex items-center gap-1.5 rounded-sm bg-surface-3 px-2.5 py-1.5 text-[12.5px] font-medium text-text-soft">
              <CheckIcon />
              Instalado
            </span>
          ) : (
            <Button
              size="sm"
              aria-label={`Instalar ${mod.name}`}
              className="rounded-sm px-3 py-1.5 text-[12.5px]"
              onClick={() => {
                onInstall(mod);
              }}
            >
              Instalar
            </Button>
          )}
          <a
            href={`https://steamcommunity.com/sharedfiles/filedetails/?id=${mod.workshopId}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Abrir ${mod.name} na Steam`}
            className="ml-auto flex items-center gap-[5px] rounded-xs text-[12.5px] font-medium text-text-muted no-underline hover:text-text"
          >
            Steam
            <ExternalLinkIcon />
          </a>
        </div>
      </div>
    </article>
  );
}
