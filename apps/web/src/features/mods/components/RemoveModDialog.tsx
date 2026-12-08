import { useRef, useState, type FormEvent } from 'react';

import { isApiError } from '@/shared/api/errors';
import { ErrorMarkIcon, TriangleMarkIcon } from '@/shared/ui/icons';
import { Button } from '@/shared/ui/primitives/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/primitives/dialog';

import type { InstalledMod } from '../types';

const GENERIC_ERROR = 'Não foi possível remover o mod. Tente de novo.';

const RISKS = [
  'Itens, veículos e construções deste mod podem sumir do mundo salvo.',
  'Personagens que carregam itens dele podem perdê-los.',
  'Não dá para desfazer depois que o jogo ligar.',
];

// A solid red like the other dangerous confirmations; unavailable until the password is typed.
const SOLID_DANGER =
  'bg-danger text-danger-solid-fg available:hover:bg-danger/90 available:hover:text-danger-solid-fg unavailable:bg-border unavailable:text-text-subtle';

interface RemoveModDialogProps {
  mod: InstalledMod | null;
  onOpenChange: (open: boolean) => void;
  onRemove: (workshopId: string, password: string) => Promise<void>;
}

function RemoveContent({
  mod,
  onOpenChange,
  onRemove,
}: {
  mod: InstalledMod;
  onOpenChange: (open: boolean) => void;
  onRemove: (workshopId: string, password: string) => Promise<void>;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dependents = mod.dependents ?? [];

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (pending || !password) return;
    setPending(true);
    setError(null);

    try {
      await onRemove(mod.workshopId, password);
    } catch (caught) {
      setError(isApiError(caught) ? caught.message : GENERIC_ERROR);
      setPending(false);
      return;
    }

    setPending(false);
    onOpenChange(false);
  }

  return (
    <DialogContent
      className="top-[110px] w-[520px]"
      onOpenAutoFocus={(event) => {
        // The safe action takes the focus first.
        event.preventDefault();
        cancelRef.current?.focus();
      }}
    >
      <form onSubmit={(event) => void handleSubmit(event)}>
        <DialogHeader>
          <DialogTitle>Remover {mod.name}?</DialogTitle>
          <DialogDescription>
            Remover um mod de um mundo em andamento pode apagar coisas que já existem nele.
          </DialogDescription>
        </DialogHeader>

        <ul className="mx-[22px] mt-3.5 list-disc rounded-md border border-danger-border bg-danger-bg py-3 pr-3.5 pl-8 text-[13px] leading-[1.6] text-danger-list-text">
          {RISKS.map((risk) => (
            <li key={risk}>{risk}</li>
          ))}
        </ul>

        {dependents.length > 0 && (
          <div className="mx-[22px] mt-3">
            <p className="mb-1.5 text-[13px] font-medium">{dependents.length} mods dependem dele</p>
            <ul className="rounded-md border border-border">
              {dependents.map((name) => (
                <li
                  key={name}
                  className="-mb-px flex items-center gap-2.5 border-b border-border px-3 py-[9px] text-[13px]"
                >
                  <TriangleMarkIcon />
                  {name}
                  <span className="ml-auto text-xs text-text-muted">vai parar de carregar</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <label className="mx-[22px] mt-3.5 flex flex-col gap-1.5 text-[13px] font-medium">
          Confirme com sua senha
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
            }}
            className="rounded-[8px] border border-border-strong bg-surface-1 px-3 py-[9px] text-sm font-normal tracking-[0.15em] outline-none focus:border-text focus:shadow-field-focus focus-visible:shadow-field-focus"
          />
        </label>

        {error && (
          <p
            role="alert"
            className="mx-[22px] mt-3 flex items-start gap-1.5 text-[12.5px] font-medium text-state-fault-fg"
          >
            <ErrorMarkIcon size={13} className="mt-0.5" />
            {error}
          </p>
        )}

        <DialogFooter>
          <Button
            ref={cancelRef}
            variant="secondary"
            aria-disabled={pending || undefined}
            onClick={() => {
              if (!pending) onOpenChange(false);
            }}
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            variant="danger"
            className={SOLID_DANGER}
            loading={pending}
            aria-disabled={!password || undefined}
          >
            Remover mod
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

// Removing a mod is dangerous: it lists what can break, names the mods that need this one, and
// asks for the password again.
export function RemoveModDialog({ mod, onOpenChange, onRemove }: RemoveModDialogProps) {
  return (
    <Dialog open={mod !== null} onOpenChange={onOpenChange}>
      {mod && (
        <RemoveContent
          key={mod.workshopId}
          mod={mod}
          onOpenChange={onOpenChange}
          onRemove={onRemove}
        />
      )}
    </Dialog>
  );
}
