import type { Author, ServerStatus } from '@dz/shared';
import { useId, useState, type ComponentProps } from 'react';

import { authorName } from '@/shared/utils/author';
import { cn } from '@/shared/utils/cn';
import { formatRelative } from '@/shared/utils/datetime';

import { ChevronToggleIcon, CheckRingIcon, CloseIcon } from './icons';

interface PendingChangeItem {
  id: string;
  author: Author;
  // The action, after the name of the author: "alterou 3 opções do mundo".
  summary: string;
  // What changed, in the words the screen shows: option names, or "2 Mod IDs".
  keys: string[];
  // When it was saved (ISO).
  at: string;
}

interface PendingChangesProps {
  items: PendingChangeItem[];
  serverStatus: ServerStatus;
  onDiscard?: (id: string) => void;
  onDiscardAll?: () => void;
  // Offered only while the server is on: it restarts the server so the changes apply.
  onApply?: () => void;
  // Closes the notice without discarding anything.
  onDismiss?: () => void;
  // The phone only reads: reviewing and discarding are done on a computer.
  readOnly?: boolean;
  // The dashed "nothing pending" line, for a list that is empty.
  showWhenEmpty?: boolean;
  now?: Date;
  className?: string;
}

const RULE = 'As mudanças valem na próxima vez que o jogo ligar.';

function pendingTitle(count: number, serverStatus: ServerStatus): string {
  const noun = serverStatus === 'off' ? 'gravada' : 'pendente';
  return count > 1 ? `${count} mudanças ${noun}s` : `${count} mudança ${noun}`;
}

const GHOST = 'cursor-pointer rounded-[6px] font-medium text-pending-action hover:bg-pending-hover';

function EmptyLine({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        'flex items-center gap-3 rounded-md border border-dashed border-border-strong px-4 py-3 text-[13px] text-text-muted',
        className,
      )}
    >
      <CheckRingIcon />
      Nenhuma mudança pendente. Tudo o que foi salvo já está valendo.
    </div>
  );
}

function ReadOnly({ items, serverStatus, className }: PendingChangesProps) {
  const sentence = items.map((item) => `${authorName(item.author)} ${item.summary}`).join(' e ');

  return (
    <section
      aria-label="Mudanças pendentes"
      className={cn(
        'rounded-[14px] border border-mark-changed-border bg-mark-changed-bg px-4 py-3.5',
        className,
      )}
    >
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <span aria-hidden className="size-2 rounded-full bg-mark-changed" />
        {pendingTitle(items.length, serverStatus)}
      </h2>
      <p className="mt-1 text-[13px] leading-normal text-pending-text">
        {sentence}. {RULE}
      </p>
      <p className="mt-2 text-[12.5px] text-pending-muted">
        Para revisar ou descartar, use o computador.
      </p>
    </section>
  );
}

function Row({
  item,
  now,
  onDiscard,
}: {
  item: PendingChangeItem;
  now?: Date;
  onDiscard?: (id: string) => void;
}) {
  const name = authorName(item.author);

  return (
    <li className="flex items-center gap-2.5 border-t border-pending-divider px-4 py-2.5 text-[13px]">
      <span
        aria-hidden
        className="grid size-5 flex-none place-items-center rounded-full bg-avatar text-[10px] font-semibold"
      >
        {name.charAt(0).toUpperCase()}
      </span>
      <span>
        <b className="font-semibold">{name}</b> {item.summary}
      </span>
      <span className="font-mono text-xs text-pending-muted">{item.keys.join(', ')}</span>
      <span className="text-xs text-pending-muted">{formatRelative(item.at, now)}</span>
      <button
        type="button"
        onClick={() => onDiscard?.(item.id)}
        aria-label={`Descartar a mudança de ${name}: ${item.summary}`}
        className={cn(GHOST, 'ml-auto px-2 py-[5px] text-[12.5px]')}
      >
        Descartar
      </button>
    </li>
  );
}

function ActionButton({ className, ...props }: ComponentProps<'button'>) {
  return (
    <button type="button" className={cn(GHOST, 'px-2 py-1.5 text-[13px]', className)} {...props} />
  );
}

// Specs, section 4. With the server off the title says "gravadas": they are already saved, and
// the rule below is always the same sentence.
function PendingChanges(props: PendingChangesProps) {
  const {
    items,
    serverStatus,
    onDiscard,
    onDiscardAll,
    onApply,
    onDismiss,
    readOnly,
    showWhenEmpty,
    now,
    className,
  } = props;
  const [open, setOpen] = useState(false);
  const listId = useId();

  if (items.length === 0) return showWhenEmpty ? <EmptyLine className={className} /> : null;
  if (readOnly) return <ReadOnly {...props} />;

  return (
    <section
      aria-label="Mudanças pendentes"
      className={cn(
        'overflow-hidden rounded-md border border-mark-changed-border bg-mark-changed-bg',
        className,
      )}
    >
      <div className="flex items-center gap-3 px-4 py-3">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => {
            setOpen((value) => !value);
          }}
          className="m-0 flex flex-1 cursor-pointer items-center gap-3 p-0 text-left"
        >
          <span aria-hidden className="size-2 flex-none rounded-full bg-mark-changed" />
          <span className="block flex-1">
            <span className="flex items-center gap-1.5 text-[13.5px] font-semibold">
              {pendingTitle(items.length, serverStatus)}
              <ChevronToggleIcon open={open} />
            </span>
            <span className="block text-[12.5px] text-pending-text">{RULE}</span>
          </span>
        </button>
        <ActionButton onClick={onDiscardAll}>Descartar todas</ActionButton>
        {onApply && (
          <button
            type="button"
            onClick={onApply}
            className="cursor-pointer rounded-sm border border-pending-action-border bg-transparent px-3 py-[7px] text-[13px] font-medium text-text"
          >
            Reiniciar para aplicar
          </button>
        )}
        {onDismiss && (
          <button
            type="button"
            aria-label="Fechar aviso (não descarta as mudanças)"
            title="Fechar"
            onClick={onDismiss}
            className={cn(GHOST, 'grid size-7 place-items-center p-0')}
          >
            <CloseIcon />
          </button>
        )}
      </div>
      {open && (
        <ul id={listId}>
          {items.map((item) => (
            <Row key={item.id} item={item} now={now} onDiscard={onDiscard} />
          ))}
        </ul>
      )}
    </section>
  );
}

export { PendingChanges };
export type { PendingChangeItem, PendingChangesProps };
