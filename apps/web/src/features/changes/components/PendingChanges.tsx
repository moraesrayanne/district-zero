import { useState } from 'react';

import { useIsOperator } from '@/features/auth';
import { useIsMobile } from '@/shared/hooks/useIsMobile';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { Button } from '@/shared/ui/primitives/button';
import { cn } from '@/shared/utils/cn';
import { formatDateTime } from '@/shared/utils/datetime';

import { useDiscardAllChanges } from '../hooks/useDiscardAllChanges';
import { useDiscardChange } from '../hooks/useDiscardChange';
import { usePendingChanges } from '../hooks/usePendingChanges';
import { describeChange } from '../utils/describe';

import { ChangeAuthor } from './ChangeAuthor';

interface PendingChangesProps {
  className?: string;
}

function countText(count: number): string {
  return count === 1 ? '1 mudança pendente' : `${count} mudanças pendentes`;
}

// The list of the changes that wait for the server to stop or restart, each with its author. A
// phone only reads it: reviewing and discarding are done on a computer, and only by the
// Administrador. Draws nothing when there
// is nothing pending.
export function PendingChanges({ className }: PendingChangesProps) {
  const { data: items } = usePendingChanges();
  const isMobile = useIsMobile();
  const operator = useIsOperator();
  const discard = useDiscardChange();
  const discardAll = useDiscardAllChanges();
  const [confirming, setConfirming] = useState(false);

  if (!items || items.length === 0) return null;
  const discarding = discard.isPending ? discard.variables : undefined;

  return (
    <div className={cn('mt-2', className)}>
      <ul
        aria-label="Mudanças pendentes"
        className="max-h-64 divide-y divide-pending-divider overflow-y-auto"
      >
        {items.map((item) => {
          const { text, workshopId } = describeChange(item.intent);
          return (
            <li
              key={item.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-[13px]"
            >
              <ChangeAuthor author={item.author} />
              <span>
                {text}{' '}
                {workshopId && (
                  <span className="font-mono text-xs text-pending-muted">{workshopId}</span>
                )}
              </span>
              <time dateTime={item.createdAt} className="text-xs text-pending-muted">
                {formatDateTime(item.createdAt)}
              </time>
              {!isMobile && !operator && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="ml-auto"
                  aria-label={`Descartar: ${text}`}
                  loading={discarding === item.id}
                  aria-disabled={discard.isPending || undefined}
                  onClick={() => {
                    if (discard.isPending) return;
                    discard.mutate(item.id);
                  }}
                >
                  Descartar
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {!isMobile && !operator && (
        <div className="mt-1 flex justify-end">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setConfirming(true);
            }}
          >
            Descartar todas
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        tone="danger"
        title="Descartar todas as mudanças pendentes?"
        description={`${countText(items.length)} ${items.length === 1 ? 'será descartada' : 'serão descartadas'} e não vão valer na próxima vez que o servidor ligar. Para refazer, é preciso pedir de novo.`}
        confirmLabel="Descartar todas"
        onConfirm={async () => {
          await discardAll.mutateAsync();
        }}
      />
    </div>
  );
}
