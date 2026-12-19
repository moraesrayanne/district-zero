import { useQueryClient } from '@tanstack/react-query';

import { AlertsList } from '@/app/layout/AlertsList';
import { useIsOperator } from '@/features/auth';
import { Banner } from '@/shared/ui/Banner';
import { WifiOffIcon } from '@/shared/ui/icons';
import { Button } from '@/shared/ui/primitives/button';
import { toast } from '@/shared/ui/primitives/sonner';
import { formatTime } from '@/shared/utils/datetime';

import { DASHBOARD_MOCK } from '../config';
import { dashboardKeys } from '../keys';
import { formatShortDay, formatShortDayTime, type PanelLayout } from '../format';
import type { DashboardSnapshot } from '../types';

// The text on a solid danger button is dark (the tinted variant is for the dialogs).
const SOLID_DANGER =
  'bg-danger text-danger-solid-fg available:hover:bg-danger/90 available:hover:text-danger-solid-fg';

// Shown as a placeholder: the dashboard retries on its own, the number is only the wait.
const RETRY_SECONDS = 10;

interface DashboardAlertsProps {
  snapshot: DashboardSnapshot;
  layout: PanelLayout;
  onRestartToApply: () => void;
}

// The banners of the Painel. With the real server the alerts come from the API (backup, pending
// and unapplied changes, in the order it sends them), followed by the loss of contact. The sample
// mode keeps its own banners, in the order of the design: backup, no contact, started outside.
export function DashboardAlerts({ snapshot, layout, onRestartToApply }: DashboardAlertsProps) {
  const queryClient = useQueryClient();
  const mobile = layout === 'mobile';
  const operator = useIsOperator();
  const failure = DASHBOARD_MOCK ? snapshot.backup.failure : null;

  return (
    <>
      {!DASHBOARD_MOCK && <AlertsList onRestartToApply={onRestartToApply} />}
      {failure && (
        <Banner
          tone="danger"
          title="O backup de hoje falhou"
          description={
            mobile
              ? `${formatShortDayTime(failure.at)} · ${failure.reason}. Último backup válido: ${formatShortDay(failure.lastValidAt)}.`
              : `${formatShortDayTime(failure.at)} · ${failure.reason}: ${failure.detail}. O último backup válido é de ${formatShortDayTime(failure.lastValidAt)}.`
          }
          actions={
            !mobile &&
            !operator && (
              <Button
                size="sm"
                variant="danger"
                className={SOLID_DANGER}
                onClick={() => toast.info('A tela de backups chega em uma próxima versão.')}
              >
                Ver backups
              </Button>
            )
          }
        />
      )}
      {snapshot.status === 'offline' && (
        <Banner
          tone="neutral"
          icon={<WifiOffIcon />}
          title="Sem comunicação com o servidor"
          description={`Não dá para saber se ele está ligado ou desligado. Última resposta às ${formatTime(snapshot.lastResponseAt)}. Tentando de novo em ${RETRY_SECONDS} s.`}
          actions={
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void queryClient.invalidateQueries({ queryKey: dashboardKeys.all })}
            >
              Tentar agora
            </Button>
          }
        />
      )}
      {DASHBOARD_MOCK && !mobile && snapshot.externalStart && snapshot.pending.length > 0 && (
        <Banner
          tone="pending"
          title="Há mudanças pendentes não aplicadas"
          description="O servidor foi ligado por fora do painel, então as mudanças abaixo ainda não estão valendo."
          actions={
            <Button size="sm" onClick={onRestartToApply}>
              Reiniciar para aplicar
            </Button>
          }
        />
      )}
    </>
  );
}
