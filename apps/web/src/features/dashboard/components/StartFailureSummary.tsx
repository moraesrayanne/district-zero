import type { StartFailure } from '@dz/shared';

import { formatTime } from '@/shared/utils/datetime';

import { startFailureReason } from '../format';

import { LogExcerpt } from './LogExcerpt';

interface StartFailureSummaryProps {
  // undefined: the reading of the failure did not work.
  failure?: StartFailure | null;
  // The sample server has no reading of the failure, only the lines it keeps in the state.
  sampleLines?: string[];
}

// "Falhou ao ligar" on the phone: only reading. The reason and the last lines come with a pointer
// to the computer, where the attempt can be undone (PRD 8.2: the phone only starts and stops).
export function StartFailureSummary({ failure, sampleLines }: StartFailureSummaryProps) {
  const sample = sampleLines !== undefined;
  const lines = sampleLines ?? failure?.lines ?? [];

  return (
    <section
      aria-labelledby="failure-title"
      className="overflow-hidden rounded-[14px] border border-border bg-surface-2"
    >
      <div className="flex flex-col gap-1.5 p-4">
        <h2 id="failure-title" className="text-[13px] font-medium text-text-muted">
          Últimas linhas do log
        </h2>
        {!sample && (
          <p className="text-[13.5px] leading-normal font-medium text-state-fault-fg">
            {failure
              ? startFailureReason(failure)
              : 'Não foi possível ler o motivo desta tentativa'}
          </p>
        )}
        {failure && (
          <p className="text-xs leading-normal text-text-muted">
            Tentativa das {formatTime(failure.attemptStartedAt)}, falhou às{' '}
            {formatTime(failure.failedAt)}.
          </p>
        )}
      </div>
      {lines.length > 0 ? (
        <LogExcerpt lines={lines} truncated={failure?.truncated ?? false} />
      ) : (
        <p className="bg-log-bg px-4 py-3 text-[13px] text-text-muted">
          Não foi possível ler o log desta tentativa.
        </p>
      )}
      <p className="border-t border-border p-4 text-[12.5px] text-text-muted">
        Para desfazer as mudanças, use o computador.
      </p>
    </section>
  );
}
