import { rootRouteId, useRouterState } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';

import { APP_NAME, ERROR_TITLE, NOT_FOUND_TITLE } from './page-titles';

// How long to wait for the heading of a screen that is still loading.
const HEADING_WAIT_MS = 5000;

export type LayoutName = 'app' | 'bare';

export function useLayoutName(): LayoutName {
  return useRouterState({
    select: (state) =>
      state.matches.findLast((match) => match.staticData.layout)?.staticData.layout ?? 'app',
  });
}

export function useIsDesktopOnlyRoute(): boolean {
  return useRouterState({
    select: (state) => state.matches.some((match) => match.staticData.desktopOnly),
  });
}

// The deepest match decides. An address no route matches leaves only the root match, and a failed
// match has no title of its own.
function usePageTitle(): string | undefined {
  return useRouterState({
    select: (state) => {
      const unmatched = state.matches.every((match) => match.routeId === rootRouteId);
      if (unmatched || state.matches.some((match) => match.status === 'notFound')) {
        return NOT_FOUND_TITLE;
      }
      if (state.matches.some((match) => match.status === 'error')) return ERROR_TITLE;
      return state.matches.findLast((match) => match.staticData.title)?.staticData.title;
    },
  });
}

export function useDocumentTitle() {
  const title = usePageTitle();

  useEffect(() => {
    document.title = title ? `${title} · ${APP_NAME}` : APP_NAME;
  }, [title]);
}

// After a client-side navigation the screen reader would stay silent, so the page heading takes
// the focus and gets read. The first load keeps the browser's own behavior. A screen that loads
// its code on demand has no heading yet when the address changes, so the focus waits for it.
export function useFocusHeadingOnNavigation() {
  const pathname = useRouterState({ select: (state) => state.resolvedLocation?.pathname });
  const previous = useRef<string | undefined>(undefined);

  useEffect(() => {
    const before = previous.current;
    previous.current = pathname;
    if (before === undefined || before === pathname) return;
    const focusHeading = () => {
      const heading = document.querySelector<HTMLElement>('main h1');
      heading?.focus();
      return heading !== null;
    };
    if (focusHeading()) return;

    const main = document.querySelector('main');
    if (!main) return;
    const observer = new MutationObserver(() => {
      if (focusHeading()) observer.disconnect();
    });
    observer.observe(main, { childList: true, subtree: true });
    const giveUp = setTimeout(() => {
      observer.disconnect();
    }, HEADING_WAIT_MS);
    return () => {
      observer.disconnect();
      clearTimeout(giveUp);
    };
  }, [pathname]);
}
