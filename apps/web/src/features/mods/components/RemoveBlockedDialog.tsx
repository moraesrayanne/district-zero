import { Link } from '@tanstack/react-router';
import { useRef } from 'react';

import { isScreenOpen } from '@/app/features';
import { LockIcon } from '@/shared/ui/icons';
import { Button } from '@/shared/ui/primitives/button';
import { buttonVariants } from '@/shared/ui/primitives/button-variants';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/primitives/dialog';

import type { InstalledMod } from '../types';

interface RemoveBlockedDialogProps {
  mod: InstalledMod | null;
  onOpenChange: (open: boolean) => void;
}

// A mod that brings the map of the current world cannot be removed; the dialog says how to free it.
export function RemoveBlockedDialog({ mod, onOpenChange }: RemoveBlockedDialogProps) {
  const map = mod?.mapInUse;
  const confirmRef = useRef<HTMLButtonElement>(null);

  return (
    <Dialog open={mod !== null} onOpenChange={onOpenChange}>
      {mod && map && (
        <DialogContent
          className="top-[110px] w-[520px]"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            confirmRef.current?.focus();
          }}
        >
          <DialogHeader className="flex flex-col gap-2">
            <span
              aria-hidden
              className="grid size-10 place-items-center rounded-md border border-border-strong bg-surface-3 [&_svg]:size-[18px]"
            >
              <LockIcon />
            </span>
            <DialogTitle>{mod.name} não pode ser removido</DialogTitle>
            <DialogDescription className="mt-0">
              Ele traz o mapa <span className="font-mono text-text">{map}</span>, que está em uso
              pelo mundo atual. Sem ele, partes do mundo salvo deixariam de existir.
            </DialogDescription>
          </DialogHeader>
          <p className="mx-[22px] mt-3.5 rounded-md border border-border bg-surface-1 px-3.5 py-3 text-[13px] leading-[1.6] text-text-soft">
            <b className="font-semibold text-text">Para remover:</b> primeiro tire{' '}
            <span className="font-mono">{map}</span> da lista de mapas em Mundo › Mundo e mapa. Isso
            também exige recomeçar o mundo.
          </p>
          <DialogFooter>
            {isScreenOpen('world') && (
              <Link
                to="/world"
                hash="world-map"
                className={buttonVariants({ variant: 'secondary' })}
              >
                Ir para Mundo e mapa
              </Link>
            )}
            <Button
              ref={confirmRef}
              onClick={() => {
                onOpenChange(false);
              }}
            >
              Entendi
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}
