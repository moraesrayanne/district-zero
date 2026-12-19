import type { Alert } from '@dz/shared';
import { useId, useState } from 'react';

import { useIsOperator } from '@/features/auth';
import { isApiError } from '@/shared/api/errors';
import { useIsMobile } from '@/shared/hooks/useIsMobile';
import { Banner } from '@/shared/ui/Banner';
import { Button } from '@/shared/ui/primitives/button';
import { formatDateTime, isSameDayInSaoPaulo } from '@/shared/utils/datetime';

import { useAcknowledgeAlert } from '../hooks/useAcknowledgeAlert';
import { backupFailureText } from '../utils/reasons';

type BackupFailed = Extract<Alert, { kind: 'backup.failed' }>;

interface BackupFailedBannerProps {
  alert: BackupFailed;
  // Announced to a screen reader the first time it shows up, and not again when the list is
  // updated: the value of the first render is the one kept.
  announce?: boolean;
  // For the tests and the sample mode; the real one is the clock of the computer.
  now?: Date;
}

function titleOf(at: string | null, now: Date): string {
  return at !== null && isSameDayInSaoPaulo(at, now)
    ? 'O backup de hoje falhou'
    : 'O backup falhou';
}

function lastValid(lastSuccessAt: string | null, mobile: boolean): string {
  if (lastSuccessAt === null) return 'Ainda não há backup válido registrado.';
  const date = formatDateTime(lastSuccessAt);
  return mobile ? `Último backup válido: ${date}.` : `O último backup válido é de ${date}.`;
}

// The failure of the backup, critical: when, why and the last good one. "Marcar como visto" hides
// it for both people; a new failure comes back by itself. A phone only reads it, and so does the
// Operador.
export function BackupFailedBanner({
  alert,
  announce = true,
  now = new Date(),
}: BackupFailedBannerProps) {
  const mobile = useIsMobile();
  const acknowledge = useAcknowledgeAlert();
  const readOnly = useIsOperator();
  const [open, setOpen] = useState(false);
  const [announced] = useState(announce);
  const detailsId = useId();
  const { at, reason, lastSuccessAt } = alert.data;
  const text = backupFailureText(reason);
  const when = at === null ? '' : `${formatDateTime(at)} · `;

  return (
    <Banner
      tone="danger"
      announce={announced}
      title={titleOf(at, now)}
      description={`${when}${text.summary}. ${lastValid(lastSuccessAt, mobile)}`}
      actions={
        mobile ? undefined : (
          <>
            <Button
              size="sm"
              variant="secondary"
              aria-expanded={open}
              aria-controls={detailsId}
              onClick={() => setOpen((value) => !value)}
            >
              Ver detalhes
            </Button>
            {!readOnly && (
              <Button
                size="sm"
                variant="secondary"
                loading={acknowledge.isPending}
                onClick={() => acknowledge.mutate(alert.id)}
              >
                {acknowledge.isPending ? 'Marcando…' : 'Marcar como visto'}
              </Button>
            )}
          </>
        )
      }
    >
      <div id={detailsId} hidden={!open || mobile} className="mt-2 text-[13px] text-danger-text">
        <p>{text.detail}</p>
      </div>
      {acknowledge.isError && (
        <p role="alert" className="mt-2 text-[13px] text-danger-text">
          {isApiError(acknowledge.error)
            ? acknowledge.error.message
            : 'Não foi possível marcar como visto. Tente de novo.'}
        </p>
      )}
    </Banner>
  );
}
