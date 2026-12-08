import { useRef, useState, type MouseEvent, type ReactNode } from 'react';

import { handleServerEvent } from '@/app/server-events';
import { useHasActiveSession } from '@/features/auth';
import { DASHBOARD_MOCK } from '@/features/dashboard';
import { useIsMobile } from '@/shared/hooks/useIsMobile';
import { useServerEvents } from '@/shared/hooks/useServerEvents';

import { MobileHeader } from './MobileHeader';
import { ShellFooterContext } from './shell-footer-context';
import { SideNav } from './SideNav';

const MAIN_ID = 'conteudo';

// A computer: the menu at the left and the screen at the right. A phone: a header on top, the
// screen under it and, when the screen asks for one, a footer that stays on the screen.
export function AppShell({ children }: { children: ReactNode }) {
  const mainRef = useRef<HTMLElement>(null);
  const [footer, setFooter] = useState<HTMLElement | null>(null);
  const isMobile = useIsMobile();
  const signedIn = useHasActiveSession();
  // The stream opens only with an active session. The sample mode has no server: no stream to
  // open and no "sem comunicação" to show.
  useServerEvents(handleServerEvent, { enabled: signedIn && !DASHBOARD_MOCK });

  // A plain #hash link would also work in a browser, but it moves the router's location.
  const skipToContent = (event: MouseEvent) => {
    event.preventDefault();
    mainRef.current?.focus();
  };

  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <a
        href={`#${MAIN_ID}`}
        onClick={skipToContent}
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-30 focus:rounded-sm focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground"
      >
        Pular para o conteúdo
      </a>
      {isMobile ? <MobileHeader /> : <SideNav />}
      <main
        id={MAIN_ID}
        ref={mainRef}
        tabIndex={-1}
        className="flex min-w-0 flex-1 flex-col gap-3 px-4 pt-4 pb-5 outline-none md:gap-(--dz-gap) md:px-[26px] md:pt-[22px] md:pb-8"
      >
        <ShellFooterContext.Provider value={footer}>{children}</ShellFooterContext.Provider>
      </main>
      {isMobile && (
        <div
          ref={setFooter}
          data-slot="shell-footer"
          className="sticky bottom-0 z-10 flex flex-col gap-2 border-t border-surface-3 bg-bg px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] empty:hidden"
        />
      )}
    </div>
  );
}
