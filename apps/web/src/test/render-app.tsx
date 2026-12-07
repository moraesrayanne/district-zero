import { QueryClient } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { render } from '@testing-library/react';

import { Providers } from '@/app/providers';
import type { SessionSource } from '@/app/guards/session';
import { createAppRouter } from '@/app/router';

function createTestQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

interface RenderAppOptions {
  session?: SessionSource;
  queryClient?: QueryClient;
}

export async function renderApp(
  path = '/',
  { session, queryClient = createTestQueryClient() }: RenderAppOptions = {},
) {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }), session);
  await router.load();

  return {
    router,
    queryClient,
    ...render(<Providers router={router} queryClient={queryClient} />),
  };
}
