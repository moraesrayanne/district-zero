import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';

import { Toaster } from '@/shared/ui/primitives/sonner';

import { useUnauthorizedRedirect } from './guards/useUnauthorizedRedirect';
import { Devtools } from './devtools';
import { queryClient as defaultQueryClient } from './query-client';
import { router as defaultRouter, type createAppRouter } from './router';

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
      <Toaster />
      <Devtools router={router} />
    </QueryClientProvider>
  );
}
