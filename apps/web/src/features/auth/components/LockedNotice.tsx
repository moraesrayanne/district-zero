import { useEffect } from 'react';

import { formatTime } from '@/shared/utils/datetime';
import { Button } from '@/shared/ui/primitives/button';

interface LockedNoticeProps {
  // ISO time the lock ends, as the API sent it.
  lockedUntil: string;
  // Called when that time arrives: the form comes back by itself.
  onElapsed: () => void;
}

// The lock screen (DZ Login, "locked"): when the account can try again, in Brasília time. There is
// no "forgot my password" here (AUT-05): the people who run the server reset it.
export function LockedNotice({ lockedUntil, onElapsed }: LockedNoticeProps) {
  useEffect(() => {
    const remaining = new Date(lockedUntil).getTime() - Date.now();
    if (remaining <= 0) {
      onElapsed();
      return;
    }
    const timer = setTimeout(onElapsed, remaining);
    return () => {
      clearTimeout(timer);
    };
  }, [lockedUntil, onElapsed]);

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex items-center gap-3.5 rounded-md border border-border-strong bg-surface-2 p-4">
        <p className="font-mono text-[30px] font-semibold tracking-[-0.02em]">
          {formatTime(lockedUntil)}
        </p>
        <p className="text-[13px] leading-[1.45] text-text-muted">até poder tentar de novo</p>
      </div>
      <p className="text-[13px] leading-[1.55] text-text-muted">
        Foram 5 tentativas erradas seguidas. Se não foi você, avise o outro administrador para
        trocar sua senha pelo servidor.
      </p>
      <Button aria-disabled="true" className="h-11 w-full rounded-[9px] text-[14.5px]">
        Entrar
      </Button>
    </div>
  );
}
