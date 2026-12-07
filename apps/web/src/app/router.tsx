import { createRouter, type RouterHistory } from '@tanstack/react-router';

import { NotFoundPage } from './layout/NotFoundPage';
import { RouteError } from './layout/RouteError';
import { routeTree } from '../routeTree.gen';

export function createAppRouter(history?: RouterHistory) {
  return createRouter({
    routeTree,
    history,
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
    // Areas that are unavailable below 768 px: hidden from the menu there, and (E2-04) guarded.
    desktopOnly: boolean;
    // "bare" is the layout without the menu, for login and first access.
    layout: 'app' | 'bare';
  }
}
