import type { AnyRouter } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';

const enabled = import.meta.env.DEV && import.meta.env.MODE !== 'test';

// The condition must stay inline, so the build drops the imports (and the packages) in production.
const QueryDevtools = enabled
  ? lazy(() =>
      import('@tanstack/react-query-devtools').then((module) => ({
        default: module.ReactQueryDevtools,
      })),
    )
  : null;

const RouterDevtools = enabled
  ? lazy(() =>
      import('@tanstack/react-router-devtools').then((module) => ({
        default: module.TanStackRouterDevtools,
      })),
    )
  : null;

export function Devtools({ router }: { router: AnyRouter }) {
  if (!QueryDevtools || !RouterDevtools) return null;

  return (
    <Suspense fallback={null}>
      <QueryDevtools buttonPosition="top-right" />
      <RouterDevtools router={router} position="top-right" />
    </Suspense>
  );
}
