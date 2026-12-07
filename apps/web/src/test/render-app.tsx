import { QueryClient } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { render } from '@testing-library/react';

import { Providers } from '@/app/providers';
import { createAppRouter } from '@/app/router';

export async function renderApp(path = '/') {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await router.load();

  return { router, ...render(<Providers router={router} queryClient={queryClient} />) };
}
