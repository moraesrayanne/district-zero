import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';

import { isApiError } from '@/shared/api/errors';
import { notifyUnauthorized } from '@/shared/api/unauthorized';

const MAX_RETRIES = 2;

// 4xx is the answer, so repeating it changes nothing. Network failures, an API that is down
// (SERVICE_UNAVAILABLE) and 5xx may pass. Any other error is a bug and repeating would hide it.
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (!isApiError(error)) return false;
  if (error.status >= 400 && error.status < 500) return false;
  return failureCount < MAX_RETRIES;
}

function handleError(error: unknown) {
  if (!isApiError(error) || error.status !== 401) return;
  notifyUnauthorized({ expired: error.code === 'SESSION_EXPIRED' });
}

// Mutations are not retried (the TanStack default): repeating a POST could do it twice.
export function createQueryClient() {
  return new QueryClient({
    queryCache: new QueryCache({ onError: handleError }),
    mutationCache: new MutationCache({ onError: handleError }),
    defaultOptions: { queries: { retry: shouldRetry } },
  });
}

export const queryClient = createQueryClient();
