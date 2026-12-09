import type { ReactNode } from 'react';

import { useIsMobile } from '@/shared/hooks/useIsMobile';
import { Banner } from '@/shared/ui/Banner';

import { usePendingChanges } from '../hooks/usePendingChanges';

import { PendingChanges } from './PendingChanges';

interface UnappliedChangesAlertProps {
  // The "Reiniciar para aplicar" button, given by the one that places the alert so this feature
  // does not depend on the power one. A phone never shows it: restarting is for the computer.
  action?: ReactNode;
}

// The server was started outside the dashboard while changes were pending: they are not in effect.
export function UnappliedChangesAlert({ action }: UnappliedChangesAlertProps) {
  const { data: items } = usePendingChanges();
  const isMobile = useIsMobile();
  if (!items || items.length === 0) return null;

  return (
    <Banner
      tone="pending"
      title="Pendências não aplicadas"
      description="O servidor foi ligado fora do painel, então as mudanças abaixo ainda não estão valendo."
      actions={isMobile ? undefined : action}
    >
      <PendingChanges />
    </Banner>
  );
}
