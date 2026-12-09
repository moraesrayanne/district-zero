import { useEffect } from 'react';

import { Banner } from '@/shared/ui/Banner';
import { formatTime } from '@/shared/utils/datetime';

interface RemovalLockedBannerProps {
  // ISO time the lock ends, as the API sent it.
  lockedUntil: string;
  onElapsed: () => void;
}

export function RemovalLockedBanner({ lockedUntil, onElapsed }: RemovalLockedBannerProps) {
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
      description={`Foram muitas tentativas erradas seguidas. Remover um mod volta a funcionar às ${formatTime(lockedUntil)}.`}
    />
  );
}
