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
import { formatRelative } from '@/shared/utils/datetime';

import { plural, type DiffEntry } from '../logic';
import type { WorldConflict } from '../types';

const COLUMNS = 'grid grid-cols-[minmax(0,1.3fr)_minmax(0,1.6fr)_80px] gap-3.5';

interface ReviewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  diff: DiffEntry[];
  // Conflicts still to decide, by option key.
  conflicts: Map<string, WorldConflict>;
  // Conflicts the person decided to win ("Usar a minha"), by option key: they replace the other's.
  replacing: Map<string, WorldConflict>;
  // How many of the options with someone else's change are decided, shown from three on.
  progress: { done: number; total: number };
  // What changed while the dialog was open, read out by screen readers.
  announcement: string;
  saving: boolean;
  // What the server refused for a reason that is not about one option; the edits stay.
  error?: string;
  // Where the focus goes when the dialog closes, if not back to the button that opened it.
  onCloseAutoFocus?: (event: Event) => void;
  onKeepTheirs: (conflict: WorldConflict) => void;
  onUseMine: (conflict: WorldConflict) => void;
  onDecideAgain: (conflict: WorldConflict) => void;
  onSave: () => void;
}

// "Revisar e salvar": the whole difference before saving, option by option, with who changed it.
// Saving stays blocked while an option has a conflict to decide.
export function ReviewDialog({
  open,
  onOpenChange,
  diff,
  conflicts,
  replacing,
  progress,
  announcement,
  saving,
  error,
  onCloseAutoFocus,
  onKeepTheirs,
  onUseMine,
  onDecideAgain,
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
          <p aria-live="polite" className="sr-only">
            {announcement}
          </p>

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
              const replaced = replacing.get(key);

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
                  {(replaced || conflict) && (
                    <div role="row">
                      <div role="cell">
                        {replaced && (
                          <div className="mx-3.5 mb-3 flex items-center gap-2.5 text-[12.5px] text-text-muted">
                            <SwapIcon size={14} />
                            <span className="flex-1">
                              Vai substituir a mudança de {authorName(replaced.author)} (&quot;
                              {replaced.value}&quot;).
                            </span>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="px-2 py-1 text-[12.5px]"
                              aria-label={`Decidir de novo o conflito de ${name}`}
                              onClick={() => {
                                onDecideAgain(replaced);
                              }}
                            >
                              Decidir de novo
                            </Button>
                          </div>
                        )}
                        {conflict && (
                          <div
                            role="group"
                            aria-label={`Conflito em ${name}`}
                            className="mx-3.5 mb-3 flex items-center gap-2.5 rounded-[8px] border border-mark-changed bg-conflict-bg px-3 py-2.5 text-[13px] leading-[1.45] text-pending-action"
                          >
                            <SwapIcon size={16} />
                            <span className="flex-1">
                              <b className="font-semibold text-text">Conflito:</b>{' '}
                              {authorName(conflict.author)} já alterou esta opção para &quot;
                              {conflict.value}&quot; {formatRelative(conflict.at)}, e você também
                              mexeu nela.
                            </span>
                            <Button
                              variant="secondary"
                              size="sm"
                              className="border-pending-action-border px-2.5 py-1.5 text-[12.5px]"
                              onClick={() => {
                                onKeepTheirs(conflict);
                              }}
                            >
                              Manter a de {authorName(conflict.author)}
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
                ? progress.total >= 3
                  ? `Resolva os conflitos para salvar: ${progress.done} de ${progress.total} resolvidos.`
                  : 'Resolva o conflito para salvar.'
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
