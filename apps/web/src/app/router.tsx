import { createRouter, type RouterHistory } from '@tanstack/react-router';

import { createSessionSource } from '@/features/auth';

import type { SessionSource } from './guards/session';
import { NotFoundPage } from './layout/NotFoundPage';
import { RouteError } from './layout/RouteError';
import { queryClient } from './query-client';
import { routeTree } from '../routeTree.gen';

export function createAppRouter(
  history?: RouterHistory,
  session: SessionSource = createSessionSource(queryClient),
) {
  return createRouter({
    routeTree,
    history,
    context: { session },
    defaultNotFoundComponent: NotFoundPage,
    defaultErrorComponent: RouteError,
  });
}

export const router = createAppRouter();

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }

  interface StaticDataRouteOption {
    // Page title: heading, menu label and document.title (as "<title> · District Zero").
    title: string;
    // Areas that are unavailable below 768 px: left out of the menu there, and the shell shows
    // DesktopOnlyNotice in place of the screen.
    desktopOnly: boolean;
    // "bare" is the layout without the menu, for login and first access.
    layout: 'app' | 'bare';
  }
}
