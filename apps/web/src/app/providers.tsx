import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';

import { useUnauthorizedRedirect } from './guards/useUnauthorizedRedirect';
import { Devtools } from './devtools';
import { queryClient as defaultQueryClient } from './query-client';
import { router as defaultRouter, type createAppRouter } from './router';

// Nothing is toasted before the first interaction, so the library stays out of the first load.
const Toaster = lazy(() =>
  import('@/shared/ui/primitives/sonner').then((module) => ({ default: module.Toaster })),
);

interface ProvidersProps {
  router?: ReturnType<typeof createAppRouter>;
  queryClient?: QueryClient;
}

export function Providers({
  router = defaultRouter,
  queryClient = defaultQueryClient,
}: ProvidersProps) {
  useUnauthorizedRedirect(router, queryClient);

  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Suspense fallback={null}>
        <Toaster />
      </Suspense>
      <Devtools router={router} />
    </QueryClientProvider>
  );
}
