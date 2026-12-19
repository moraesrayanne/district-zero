import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';

import type { SessionSource } from '@/app/guards/session';
import { Toaster } from '@/shared/ui/primitives/sonner';

export function createTestQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
}

// The router requires this on every route (see StaticDataRouteOption in app/router.tsx).
const STATIC_DATA = { title: '', desktopOnly: false, layout: 'app' } as const;

const signedIn: SessionSource = {
  get: () =>
    Promise.resolve({ state: 'active', user: { id: 1, username: 'admin', role: 'admin' } }),
};

interface RenderWithProvidersOptions {
  // The address the in-memory history starts at.
  route?: string;
  session?: SessionSource;
  queryClient?: QueryClient;
}

// Renders one component with a new QueryClient and an in-memory router, without the route tree:
// for a whole screen with its guards, use renderApp.
export async function renderWithProviders(
  ui: ReactNode,
  {
    route = '/',
    session = signedIn,
    queryClient = createTestQueryClient(),
  }: RenderWithProvidersOptions = {},
) {
  const rootRoute = createRootRouteWithContext<{ session: SessionSource }>()({
    component: () => ui,
    staticData: STATIC_DATA,
  });
  // Catches any address, so a Link to another screen resolves instead of showing "not found".
  const anyRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '$',
    component: () => null,
    staticData: STATIC_DATA,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([anyRoute]),
    history: createMemoryHistory({ initialEntries: [route] }),
    context: { session },
  });
  await router.load();

  return {
    router,
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
        <Toaster />
      </QueryClientProvider>,
    ),
  };
}
