import type { QueryClient } from '@tanstack/react-query';
import type { AnyRouter } from '@tanstack/react-router';
import { useEffect } from 'react';

import { onUnauthorized } from '@/shared/api/unauthorized';

import { safeRedirect } from './safe-redirect';

// Login and first access answer 401 as part of their normal work (wrong password, for example).
const PUBLIC_PREFIXES = ['/login', '/first-access'];

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

// A 401 anywhere means the session is gone: drop what was cached for it and go to the login,
// remembering where the person was. Several requests failing together navigate only once.
export function useUnauthorizedRedirect(router: AnyRouter, queryClient: QueryClient) {
  useEffect(() => {
    let navigating = false;

    const unsubscribe = onUnauthorized(({ expired }) => {
      if (navigating) return;
      if (isPublicPath(router.state.location.pathname)) return;

      navigating = true;
      queryClient.clear();
      void router
        .navigate({
          to: '/login',
          search: {
            redirect: safeRedirect(router.state.location.href),
            reason: expired ? 'expired' : undefined,
          },
          replace: true,
        })
        .finally(() => {
          navigating = false;
        });
    });

    return unsubscribe;
  }, [router, queryClient]);
}
