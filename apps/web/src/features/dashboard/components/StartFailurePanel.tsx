import type { StartFailure } from '@dz/shared';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { useIsOperator } from '@/features/auth';
import { useCopyToClipboard } from '@/shared/hooks/useCopyToClipboard';
import { buttonVariants } from '@/shared/ui/primitives/button-variants';
import { Button } from '@/shared/ui/primitives/button';
import { toast } from '@/shared/ui/primitives/sonner';
import { cn } from '@/shared/utils/cn';
import { formatTime } from '@/shared/utils/datetime';

import { startFailureReason } from '../format';

import { LogExcerpt } from './LogExcerpt';

const FULL_LOG_URL = '/api/server/start-failure/log';

interface StartFailurePanelProps {
  // undefined: the reading of the failure did not work; the full log is still there to open.
  failure: StartFailure | null | undefined;
  // The way out that needs the password (undo the last changes), given by the one that places the
  // panel so it stays a plain view of the failure.
  undo?: ReactNode;
}

// What the person needs to get out of "Falhou ao ligar" without SSH (PRD 4): why, what the log
// said, the whole text of the attempt and the live log, and the undo of the last changes when it is given.
export function StartFailurePanel({ failure, undo }: StartFailurePanelProps) {
  const { copied, copy } = useCopyToClipboard();
  const lines = failure?.lines ?? [];
  // The game log is the Administrador's: the Operador keeps the excerpt of the failure.
  const operator = useIsOperator();

  const copyLines = async () => {
    if (await copy(lines.join('\n'))) return;
    toast.error('Não foi possível copiar. Selecione o texto e copie à mão.');
  };

  return (
    <section
      aria-labelledby="failure-title"
      className="flex items-stretch overflow-hidden rounded-lg border border-border bg-surface-2"
    >
      <div className="flex w-[240px] flex-none flex-col gap-2 border-r border-border p-(--dz-card-padding)">
        <h2 id="failure-title" className="text-[12.5px] font-medium text-text-muted">
          Últimas linhas do log
        </h2>
        <p className="text-[13px] leading-normal font-medium text-state-fault-fg">
          {failure ? startFailureReason(failure) : 'Não foi possível ler o motivo desta tentativa'}
        </p>
        {failure && (
          <p className="text-xs leading-normal text-text-muted">
            Tentativa das {formatTime(failure.attemptStartedAt)}, falhou às{' '}
            {formatTime(failure.failedAt)}.
          </p>
        )}
        <div className="mt-auto flex flex-col items-start gap-2">
          {undo}
          {lines.length > 0 && (
            <Button
              variant="secondary"
              size="sm"
              className="px-3 py-1.5 text-[12.5px]"
              onClick={() => void copyLines()}
            >
              Copiar linhas
            </Button>
          )}
          {!operator && (
            <>
              <a
                href={FULL_LOG_URL}
                target="_blank"
                rel="noopener"
                className={cn(
                  buttonVariants({ variant: 'secondary', size: 'sm' }),
                  'px-3 py-1.5 text-[12.5px]',
                )}
              >
                Ver o log completo
                <span className="sr-only"> (abre em outra aba)</span>
              </a>
              {/* This panel is only in the layout of the computer, as the Log screen is. */}
              <Link
                to="/log"
                className={cn(
                  buttonVariants({ variant: 'secondary', size: 'sm' }),
                  'px-3 py-1.5 text-[12.5px]',
                )}
              >
                Abrir o log ao vivo
              </Link>
            </>
          )}
          <span role="status" className="min-h-4 text-xs text-text-muted">
            {copied ? 'Linhas copiadas' : ''}
          </span>
        </div>
      </div>
      {lines.length > 0 ? (
        <LogExcerpt lines={lines} truncated={failure?.truncated ?? false} />
      ) : (
        <p className="flex min-w-0 flex-1 items-center bg-log-bg px-4 py-3 text-[13px] text-text-muted">
          Não foi possível ler o log desta tentativa. O log completo pode ter mais informações.
        </p>
      )}
    </section>
  );
}
