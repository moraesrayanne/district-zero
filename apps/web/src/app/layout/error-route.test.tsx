import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { RootLayout } from './RootLayout';
import { RouteError } from './RouteError';

// A route whose loading fails, as when its code file is gone after a new release.
describe('route that fails to load', () => {
  it('shows the error screen inside the layout and sets the title', async () => {
    const rootRoute = createRootRoute({
      staticData: { title: '', desktopOnly: false, layout: 'app' },
      component: RootLayout,
    });
    const brokenRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/broken',
      staticData: { title: 'Quebrada', desktopOnly: false, layout: 'bare' },
      loader: () => {
        throw new Error('Failed to fetch dynamically imported module');
      },
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([brokenRoute]),
      history: createMemoryHistory({ initialEntries: ['/broken'] }),
      defaultErrorComponent: RouteError,
    });

    render(
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('heading', { level: 1, name: 'Algo deu errado' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Recarregar a página' })).toBeVisible();
    expect(within(screen.getByRole('main')).getByRole('heading', { level: 1 })).toBeVisible();
    expect(document.title).toBe('Algo deu errado · District Zero');
  });
});
