import { useEffect, useState } from 'react';

import { PasswordConfirmDialog } from '@/features/auth';
import { Banner } from '@/shared/ui/Banner';
import { Button } from '@/shared/ui/primitives/button';
import { formatTime } from '@/shared/utils/datetime';

import { useUndoLastChanges } from '../hooks/useUndoLastChanges';
import { useUndoPreview } from '../hooks/useUndoPreview';
import { undoSummary } from '../utils/undo-summary';

function Locked({ until, onElapsed }: { until: string; onElapsed: () => void }) {
  useEffect(() => {
    const remaining = new Date(until).getTime() - Date.now();
    if (remaining <= 0) {
      onElapsed();
      return;
    }
    const timer = setTimeout(onElapsed, remaining);
    return () => {
      clearTimeout(timer);
    };
  }, [until, onElapsed]);

  return (
    <Banner
      tone="danger"
      title="Conta bloqueada por enquanto"
      description={`Foram muitas tentativas erradas seguidas. Desfazer volta a funcionar às ${formatTime(until)}.`}
    />
  );
}

// The way out of "Falhou ao ligar" for whoever has no SSH (PRD 4): takes back the changes of the
// last cycle after the password again, and the server tries to start. Without anything to take
// back there is no button, only the reason why.
export function UndoLastChanges() {
  const preview = useUndoPreview();
  const undo = useUndoLastChanges();
  const [asking, setAsking] = useState(false);
  const [lockedUntil, setLockedUntil] = useState<string | null>(null);

  if (!preview.data) return null;
  if (!preview.data.available) {
    return (
      <p className="text-xs leading-normal text-text-muted">
        Nenhuma mudança feita pelo dashboard no último ciclo. Confira o log; para voltar versões
        mais antigas, é preciso acesso à VPS.
      </p>
    );
  }

  return (
    <div className="flex flex-col items-start gap-2">
      {lockedUntil && (
        <Locked
          until={lockedUntil}
          onElapsed={() => {
            setLockedUntil(null);
          }}
        />
      )}
      <Button
        size="sm"
        className="px-3 py-1.5 text-[12.5px]"
        onClick={() => {
          setAsking(true);
        }}
      >
        Desfazer as últimas mudanças e tentar de novo
      </Button>
      <PasswordConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Desfazer as últimas mudanças?"
        description={undoSummary(preview.data)}
        confirmLabel="Desfazer e tentar de novo"
        tone="danger"
        onConfirm={async (password) => {
          await undo.mutateAsync(password);
        }}
        onLocked={setLockedUntil}
      />
    </div>
  );
}
