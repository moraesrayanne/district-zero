import { useRef, type MouseEvent, type ReactNode } from 'react';

import { handleServerEvent } from '@/app/server-events';
import { useServerEvents } from '@/shared/hooks/useServerEvents';

import { ActionBar } from './ActionBar';
import { AlertArea } from './AlertArea';
import { SideNav } from './SideNav';

const MAIN_ID = 'conteudo';

export function AppShell({ children }: { children: ReactNode }) {
  const mainRef = useRef<HTMLElement>(null);
  useServerEvents(handleServerEvent);

  // A plain #hash link would also work in a browser, but it moves the router's location.
  const skipToContent = (event: MouseEvent) => {
    event.preventDefault();
    mainRef.current?.focus();
  };

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[var(--spacing-nav)_1fr]">
      <a
        href={`#${MAIN_ID}`}
        onClick={skipToContent}
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-30 focus:rounded-md focus:bg-accent-solid focus:px-3 focus:py-2 focus:text-accent-solid-fg"
      >
        Pular para o conteúdo
      </a>
      <SideNav />
      <div className="flex min-w-0 flex-col pb-[calc(var(--spacing-action-bar)+env(safe-area-inset-bottom))]">
        <AlertArea />
        <main
          id={MAIN_ID}
          ref={mainRef}
          tabIndex={-1}
          className="flex-1 space-y-card p-page outline-none"
        >
          {children}
        </main>
      </div>
      <ActionBar />
    </div>
  );
}
