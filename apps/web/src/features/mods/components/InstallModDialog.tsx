import { useState } from 'react';

import { isApiError } from '@/shared/api/errors';
import { CheckIcon, ErrorMarkIcon, OctagonIcon, OkMarkIcon } from '@/shared/ui/icons';
import { ListField } from '@/shared/ui/ListField';
import { ModTile } from '@/shared/ui/ModTile';
import { Button } from '@/shared/ui/primitives/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/primitives/dialog';

import type { InstallRequest, ModDependency, WorkshopMod } from '../types';

const GENERIC_ERROR = 'Não foi possível instalar o mod. Tente de novo.';

interface InstallModDialogProps {
  mod: WorkshopMod | null;
  onOpenChange: (open: boolean) => void;
  onInstall: (request: InstallRequest) => Promise<void>;
}

function DependencyNote({
  dependency,
  checked,
  onCheckedChange,
}: {
  dependency: ModDependency;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const box = 'mt-2 rounded-[9px] border bg-surface-1 px-3 py-2.5 text-[13px] leading-normal';

  if (dependency.installed) {
    return (
      <div className={`${box} flex gap-2.5 border-border text-text-soft`}>
        <OkMarkIcon size={14} className="mt-[3px]" />
        <span>
          Depende de <b className="font-semibold">{dependency.name}</b> (
          <span className="font-mono">{dependency.modId}</span>), que já está instalado.
        </span>
      </div>
    );
  }

  return (
    <div className={`${box} flex flex-col gap-2 border-border-hover text-text-soft`}>
      <div className="flex gap-2.5">
        <OctagonIcon size={14} className="mt-[3px]" />
        <span>
          Falta uma dependência: <b className="font-semibold">{dependency.name}</b> (
          <span className="font-mono">{dependency.modId}</span>). Sem ela, este mod não carrega.
        </span>
      </div>
      <label className="flex items-center gap-2 pl-6 text-[13px] font-medium text-text">
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => {
            onCheckedChange(event.target.checked);
          }}
          className="accent-primary"
        />
        Instalar {dependency.name} junto
      </label>
    </div>
  );
}

function InstallContent({
  mod,
  onOpenChange,
  onInstall,
}: {
  mod: WorkshopMod;
  onOpenChange: (open: boolean) => void;
  onInstall: (request: InstallRequest) => Promise<void>;
}) {
  const [modIds, setModIds] = useState(mod.modIds);
  const [withDependency, setWithDependency] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const detected = mod.modIds.length;
  const empty = modIds.length === 0;

  async function handleInstall() {
    if (pending || empty) return;
    setPending(true);
    setError(null);

    try {
      await onInstall({ workshopId: mod.workshopId, modIds, withDependency });
    } catch (caught) {
      setError(isApiError(caught) ? caught.message : GENERIC_ERROR);
      setPending(false);
      return;
    }

    setPending(false);
    onOpenChange(false);
  }

  return (
    <DialogContent className="top-[110px] w-[520px]">
      <DialogHeader className="flex gap-3.5 pb-0">
        <ModTile abbr={mod.abbr} size="dialog" />
        <div>
          <DialogTitle>Instalar {mod.name}</DialogTitle>
          <DialogDescription className="mt-[3px] font-mono text-[12.5px]">
            Workshop ID {mod.workshopId}
          </DialogDescription>
        </div>
      </DialogHeader>

      <div className="flex flex-col gap-1.5 px-[22px] pt-4">
        <ListField label="Mod IDs" values={modIds} onChange={setModIds} />
        <span className="flex items-center gap-1.5 text-[12.5px] text-text-muted">
          <CheckIcon />
          {detected} {detected > 1 ? 'Mod IDs detectados' : 'Mod ID detectado'} na página da
          Workshop. Edite se precisar.
        </span>
        {mod.dependency && (
          <DependencyNote
            dependency={mod.dependency}
            checked={withDependency}
            onCheckedChange={setWithDependency}
          />
        )}
        {error && (
          <p
            role="alert"
            className="mt-2 flex items-start gap-1.5 text-[12.5px] font-medium text-state-fault-fg"
          >
            <ErrorMarkIcon size={13} className="mt-0.5" />
            {error}
          </p>
        )}
      </div>

      <DialogFooter className="items-center">
        <span className="mr-auto text-[12.5px] text-text-muted">
          É baixado na próxima vez que o jogo ligar.
        </span>
        <Button
          variant="secondary"
          aria-disabled={pending || undefined}
          onClick={() => {
            if (!pending) onOpenChange(false);
          }}
        >
          Cancelar
        </Button>
        <Button
          loading={pending}
          aria-disabled={empty || undefined}
          disabledReason={empty ? 'Informe ao menos um Mod ID.' : undefined}
          onClick={() => void handleInstall()}
        >
          Instalar
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

// "Instalar" on a Workshop card, or "Instalar por ID". The Mod IDs come from the Workshop page
// and can be edited; a missing dependency is offered with the mod.
export function InstallModDialog({ mod, onOpenChange, onInstall }: InstallModDialogProps) {
  return (
    <Dialog open={mod !== null} onOpenChange={onOpenChange}>
      {mod && (
        <InstallContent
          key={mod.workshopId}
          mod={mod}
          onOpenChange={onOpenChange}
          onInstall={onInstall}
        />
      )}
    </Dialog>
  );
}
