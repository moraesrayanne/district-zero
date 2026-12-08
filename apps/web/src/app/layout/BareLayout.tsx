import type { ReactNode } from 'react';

import { Logo } from '@/shared/ui/icons';

import { APP_NAME, APP_VERSION } from './page-titles';

// Login and first access, as in DZ Login: the name of the app on top, one column of 400 px
// (the full width on a phone) and, on a computer, a footer. There is no menu.
export function BareLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-bg bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,var(--dz-glow),transparent_70%)]">
      <header className="flex flex-none items-center gap-[9px] px-5 py-2.5 md:px-7 md:py-[22px]">
        <Logo size={26} />
        <p className="text-base font-semibold tracking-[-0.01em]">{APP_NAME}</p>
      </header>
      <main className="flex flex-1 justify-center px-[22px] pt-3 pb-7 md:items-center md:p-6">
        <div className="flex w-full max-w-[400px] flex-col gap-5">{children}</div>
      </main>
      <footer className="hidden flex-none justify-between border-t border-surface-2 px-7 py-[18px] text-xs text-text-subtle md:flex">
        <span className="text-text-muted">Painel privado do servidor {APP_NAME}</span>
        <span className="font-mono text-text-muted">{APP_VERSION}</span>
      </footer>
    </div>
  );
}
