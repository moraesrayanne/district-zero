import type { Alert } from '@dz/shared';

import { Banner } from '@/shared/ui/Banner';
import { formatTime } from '@/shared/utils/datetime';

type BackupRunning = Extract<Alert, { kind: 'backup.running' }>;

// Informative: the actions that change the server wait for the end of the backup.
export function BackupRunningBanner({ alert }: { alert: BackupRunning }) {
  const { since } = alert.data;
  const started = since === null ? '' : ` Começou às ${formatTime(since)}.`;

  return (
    <Banner
      tone="neutral"
      title="Backup em andamento"
      description={`Ligar, desligar, reiniciar e gravar mudanças ficam bloqueados até o fim do backup.${started}`}
    />
  );
}
