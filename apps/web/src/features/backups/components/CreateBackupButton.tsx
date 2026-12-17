import { useId, useState } from 'react';

import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { Button } from '@/shared/ui/primitives/button';
import { toast } from '@/shared/ui/primitives/sonner';
import { formatTime } from '@/shared/utils/datetime';

import { useRequestBackup, useServerOff } from '../hooks/useBackups';
import type { BackupsView } from '../types';

interface CreateBackupButtonProps {
  view: Pick<BackupsView, 'running' | 'requestPending' | 'nextRequestAt'>;
}

// Why the button does nothing, in words: the attribute alone would tell nobody.
function disabledReason(
  view: CreateBackupButtonProps['view'],
  serverOff: boolean | undefined,
): string | null {
  if (view.running) return 'Há um backup em andamento.';
  if (view.requestPending) return 'Aguardando o início do backup.';
  if (serverOff === false) return 'Desligue o servidor para criar um backup.';
  if (view.nextRequestAt) {
    return `O próximo backup pode ser pedido às ${formatTime(view.nextRequestAt)}.`;
  }
  return null;
}

// "Criar backup agora" (BKP-03): asks for a backup that the server starts by itself. It needs the
// server off, so the copy is consistent.
export function CreateBackupButton({ view }: CreateBackupButtonProps) {
  const serverOff = useServerOff();
  const request = useRequestBackup();
  const [asking, setAsking] = useState(false);
  const reasonId = useId();
  const reason = disabledReason(view, serverOff.data);

  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        size="sm"
        aria-disabled={reason !== null || undefined}
        aria-describedby={reason ? reasonId : undefined}
        onClick={() => {
          if (reason === null) setAsking(true);
        }}
      >
        Criar backup agora
      </Button>
      {reason && (
        <p id={reasonId} className="text-[12.5px] text-text-muted">
          {reason}
        </p>
      )}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Criar um backup agora?"
        description="O backup leva alguns minutos e o servidor precisa estar desligado. Só um pedido pode esperar por vez, e o próximo só pode ser feito depois de 1 hora."
        confirmLabel="Criar backup"
        onConfirm={async () => {
          await request.mutateAsync();
          toast.success('Backup pedido. Ele começa em instantes.');
        }}
      />
    </div>
  );
}
