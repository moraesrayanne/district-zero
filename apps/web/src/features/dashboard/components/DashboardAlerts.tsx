import { useQueryClient } from '@tanstack/react-query';

import { Banner } from '@/shared/ui/Banner';
import { WifiOffIcon } from '@/shared/ui/icons';
import { Button } from '@/shared/ui/primitives/button';
import { toast } from '@/shared/ui/primitives/sonner';
import { formatTime } from '@/shared/utils/datetime';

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

// The banners of the Painel, in the order of the design: backup, no contact, started outside.
export function DashboardAlerts({ snapshot, layout, onRestartToApply }: DashboardAlertsProps) {
  const queryClient = useQueryClient();
  const mobile = layout === 'mobile';
  const failure = snapshot.backup.failure;

  return (
    <>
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
            !mobile && (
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
      {!mobile && snapshot.externalStart && snapshot.pending.length > 0 && (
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
