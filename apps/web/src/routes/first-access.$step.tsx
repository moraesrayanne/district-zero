import { createFileRoute } from '@tanstack/react-router';
import { Suspense } from 'react';

import { requireFirstAccessStep } from '@/app/guards/login-guards';
import { safeRedirect } from '@/app/guards/safe-redirect';
import { FirstAccessPage } from '@/features/auth';

export const Route = createFileRoute('/first-access/$step')({
  staticData: { title: 'Primeiro acesso', desktopOnly: false, layout: 'bare' },
  // The login brings the person here with the address they were going to.
  validateSearch: (search): { redirect?: string } => ({ redirect: safeRedirect(search.redirect) }),
  beforeLoad: requireFirstAccessStep,
  component: FirstAccessRoute,
});

function FirstAccessRoute() {
  const { step } = Route.useParams();
  const { redirect } = Route.useSearch();
  return (
    <Suspense fallback={null}>
      <FirstAccessPage step={step} redirect={redirect} />
    </Suspense>
  );
}
