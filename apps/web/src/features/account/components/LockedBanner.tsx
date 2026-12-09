import { useEffect } from 'react';

import { Banner } from '@/shared/ui/Banner';
import { formatTime } from '@/shared/utils/datetime';

interface LockedBannerProps {
  // ISO time the lock ends, as the API sent it.
  lockedUntil: string;
  // Called when that time arrives: the banner goes away by itself.
  onElapsed: () => void;
}

// Too many wrong passwords or codes: the open session keeps working, but nothing that asks for
// the password or a code does, until the time below.
export function LockedBanner({ lockedUntil, onElapsed }: LockedBannerProps) {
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
    <Banner
      tone="danger"
      title="Conta bloqueada por enquanto"
      description={`Foram muitas tentativas erradas seguidas. Trocar a senha ou o autenticador volta a funcionar às ${formatTime(lockedUntil)}.`}
    />
  );
}
