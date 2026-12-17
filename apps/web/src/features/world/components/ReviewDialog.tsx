import { useRef } from 'react';

import { ErrorMarkIcon, SwapIcon } from '@/shared/ui/icons';
import { Button } from '@/shared/ui/primitives/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/primitives/dialog';
import { authorName } from '@/shared/utils/author';
import { cn } from '@/shared/utils/cn';

import { plural, type DiffEntry } from '../logic';
import type { WorldConflict } from '../types';

const COLUMNS = 'grid grid-cols-[minmax(0,1.3fr)_minmax(0,1.6fr)_80px] gap-3.5';

interface ReviewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  diff: DiffEntry[];
  // Conflicts still to decide, by option key.
  conflicts: Map<string, WorldConflict>;
  saving: boolean;
  // What the server refused for a reason that is not about one option; the edits stay.
  error?: string;
  // Where the focus goes when the dialog closes, if not back to the button that opened it.
  onCloseAutoFocus?: (event: Event) => void;
  onKeepTheirs: (conflict: WorldConflict) => void;
  onUseMine: (conflict: WorldConflict) => void;
  onSave: () => void;
}

// "Revisar e salvar": the whole difference before saving, option by option, with who changed it.
// Saving stays blocked while an option has a conflict to decide.
export function ReviewDialog({
  open,
  onOpenChange,
  diff,
  conflicts,
  saving,
  error,
  onCloseAutoFocus,
  onKeepTheirs,
  onUseMine,
  onSave,
}: ReviewDialogProps) {
  const backRef = useRef<HTMLButtonElement>(null);
  const blocked = diff.some(({ key }) => conflicts.has(key));
  const count = plural(diff.length, 'alteração', 'alterações');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <DialogContent
          className="top-24 w-[680px]"
          onCloseAutoFocus={onCloseAutoFocus}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            backRef.current?.focus();
          }}
        >
          <DialogHeader className="pb-1.5">
            <DialogTitle>Revisar {count}</DialogTitle>
            <DialogDescription>
              As mudanças valem na próxima vez que o jogo ligar. Com o servidor ligado, elas ficam
              nas pendências do Painel até ele desligar ou reiniciar.
            </DialogDescription>
          </DialogHeader>

          <div
            role="table"
            aria-label="Alterações"
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrollable region must be reachable by keyboard
            tabIndex={0}
            className="mx-[22px] mt-3 max-h-[min(50dvh,440px)] overflow-y-auto rounded-md border border-border"
          >
            <div
              role="row"
              className={cn(
                COLUMNS,
                'border-b border-border px-3.5 py-[9px] text-xs font-medium text-text-muted',
              )}
            >
              <span role="columnheader">Opção</span>
              <span role="columnheader">Antes → depois</span>
              <span role="columnheader">Quem</span>
            </div>
            {diff.map(({ key, name, before, after, linked }) => {
              const conflict = conflicts.get(key);

              return (
                <div
                  key={key}
                  className={cn(
                    'border-b border-divider last:border-b-0',
                    conflict && 'bg-conflict-row',
                  )}
                >
                  <div role="row" className={cn(COLUMNS, 'items-center px-3.5 py-[11px]')}>
                    <div role="cell">
                      <p className="text-[13.5px] font-medium">{name}</p>
                      <p className="font-mono text-[11.5px] text-text-faint">{key}</p>
                      {linked && (
                        <p className="mt-0.5 text-[11.5px] font-medium text-mark-changed-fg">
                          alterada junto
                        </p>
                      )}
                    </div>
                    <div role="cell" className="flex flex-wrap items-center gap-2 text-[13px]">
                      <span className="text-text-muted line-through decoration-text-subtle">
                        {before}
                      </span>
                      <span aria-hidden className="text-text-faint">
                        →
                      </span>
                      <span className="rounded-[5px] border border-mark-changed-border bg-mark-changed-bg px-2 py-0.5">
                        {after}
                      </span>
                    </div>
                    <span role="cell" className="text-[13px] font-medium">
                      Você
                    </span>
                  </div>
                  {conflict && (
                    <div className="mx-3.5 mb-3 flex items-center gap-2.5 rounded-[8px] border border-mark-changed bg-conflict-bg px-3 py-2.5 text-[13px] leading-[1.45] text-pending-action">
                      <SwapIcon size={16} />
                      <span className="flex-1">
                        <b className="font-semibold text-text">Conflito:</b>{' '}
                        {authorName(conflict.author)} salvou &quot;{conflict.value}&quot; neste
                        campo há {conflict.minutesAgo} min, depois que você abriu a página.
                      </span>
                      <Button
                        variant="secondary"
                        size="sm"
                        className="border-pending-action-border px-2.5 py-1.5 text-[12.5px]"
                        onClick={() => {
                          onKeepTheirs(conflict);
                        }}
                      >
                        Manter a do {authorName(conflict.author)}
                      </Button>
                      <Button
                        size="sm"
                        className="px-2.5 py-1.5 text-[12.5px]"
                        onClick={() => {
                          onUseMine(conflict);
                        }}
                      >
                        Usar a minha
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {error && (
            <p
              role="alert"
              className="mx-[22px] mt-3 flex items-start gap-2 rounded-[8px] border border-danger px-3 py-2.5 text-[13px] leading-[1.45] font-medium text-state-fault-fg"
            >
              <ErrorMarkIcon size={14} className="mt-0.5 flex-none" />
              {error}
            </p>
          )}

          <DialogFooter className="items-center">
            <span className="mr-auto text-[12.5px] text-text-muted">
              {blocked
                ? 'Resolva o conflito para salvar.'
                : 'A Atividade guarda quem alterou cada opção.'}
            </span>
            <Button
              ref={backRef}
              variant="secondary"
              aria-disabled={saving || undefined}
              onClick={() => {
                if (!saving) onOpenChange(false);
              }}
            >
              Voltar
            </Button>
            <Button loading={saving} aria-disabled={blocked || undefined} onClick={onSave}>
              Salvar {count}
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}
