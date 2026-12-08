import type { QueryClient } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { render } from '@testing-library/react';

import { Providers } from '@/app/providers';
import type { SessionSource } from '@/app/guards/session';
import { createAppRouter } from '@/app/router';
import { createSessionSource } from '@/features/auth';

import { createTestQueryClient } from './render';

interface RenderAppOptions {
  session?: SessionSource;
  queryClient?: QueryClient;
}

export async function renderApp(
  path = '/',
  { session, queryClient = createTestQueryClient() }: RenderAppOptions = {},
) {
  // Without a source of its own, the app reads the session from the simulated API (msw/handlers/auth).
  const router = createAppRouter(
    createMemoryHistory({ initialEntries: [path] }),
    session ?? createSessionSource(queryClient),
  );
  await router.load();

  return {
    router,
    queryClient,
    ...render(<Providers router={router} queryClient={queryClient} />),
  };
}
