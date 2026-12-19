import { useCallback, useState } from 'react';

import { PageHeader } from '@/app/layout/PageHeader';
import { ROLE_LABELS, useSessionUser } from '@/features/auth';

import { LockedBanner } from './LockedBanner';
import { PasswordCard } from './PasswordCard';
import { SessionsCard } from './SessionsCard';
import { TotpCard } from './TotpCard';

// The Conta screen (DZ Conta): password, two-step verification and sessions. Changing the password
// or the authenticator asks for the password again (AUT-07).
export function AccountPage() {
  const user = useSessionUser();
  const [lockedUntil, setLockedUntil] = useState<string | null>(null);
  const clearLock = useCallback(() => {
    setLockedUntil(null);
  }, []);

  return (
    <>
      <PageHeader
        eyebrow={user ? `${user.username} · ${ROLE_LABELS[user.role]}` : 'Sua conta'}
        title="Conta"
        alerts={lockedUntil && <LockedBanner lockedUntil={lockedUntil} onElapsed={clearLock} />}
      />
      <div className="flex max-w-[820px] flex-col gap-[22px]">
        <PasswordCard onLocked={setLockedUntil} />
        <TotpCard onLocked={setLockedUntil} />
        <SessionsCard />
      </div>
    </>
  );
}
