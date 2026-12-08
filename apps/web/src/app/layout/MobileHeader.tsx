import { lazy, Suspense, useState } from 'react';

import { Logo } from '@/shared/ui/icons';

import { APP_NAME } from './page-titles';
import { useSessionUser } from './useSessionUser';

// The sheet loads on the first tap: the dialog code is not worth the Painel's first load.
const AccountSheet = lazy(() =>
  import('./AccountSheet').then((module) => ({ default: module.AccountSheet })),
);

// The phone has no side menu: the logo, and the avatar that opens the account sheet.
export function MobileHeader() {
  const user = useSessionUser();
  const [open, setOpen] = useState(false);
  // Stays true after the first tap so the sheet can play its closing animation.
  const [opened, setOpened] = useState(false);

  return (
    <header className="sticky top-0 z-10 flex flex-none items-center gap-[9px] border-b border-surface-3 bg-bg px-[18px] pt-2 pb-3">
      <Logo size={26} />
      <p className="text-base font-semibold tracking-[-0.01em]">{APP_NAME}</p>
      <button
        type="button"
        aria-label={`Conta de ${user?.username ?? ''}`}
        onClick={() => {
          setOpened(true);
          setOpen(true);
        }}
        className="-mr-1.5 ml-auto grid size-11 cursor-pointer place-items-center rounded-full"
      >
        <span
          aria-hidden
          className="grid size-8 place-items-center rounded-full bg-avatar text-[13px] font-semibold"
        >
          {user?.username.charAt(0).toUpperCase()}
        </span>
      </button>
      {opened && (
        <Suspense fallback={null}>
          <AccountSheet open={open} onOpenChange={setOpen} username={user?.username ?? ''} />
        </Suspense>
      )}
    </header>
  );
}
