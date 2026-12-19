import { Banner } from '@/shared/ui/Banner';

import { usePendingChanges } from '../hooks/usePendingChanges';

import { PendingChanges } from './PendingChanges';

// The notice of the top of the Painel. When it appears is decided by the one that places it.
export function PendingChangesAlert() {
  const { data: items } = usePendingChanges();
  if (!items || items.length === 0) return null;

  return (
    <Banner
      tone="pending"
      title="Alterações pendentes"
      description="Valem quando o servidor desligar ou reiniciar."
    >
      <PendingChanges />
    </Banner>
  );
}
