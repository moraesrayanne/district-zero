import { createFileRoute } from '@tanstack/react-router';
import { Suspense } from 'react';

import { requireCodeStage } from '@/app/guards/login-guards';
import { safeRedirect } from '@/app/guards/safe-redirect';
import { TotpPage } from '@/features/auth';

export const Route = createFileRoute('/login/2fa')({
  staticData: { title: 'Verificação em duas etapas', desktopOnly: false, layout: 'bare' },
  validateSearch: (search): { redirect?: string } => ({ redirect: safeRedirect(search.redirect) }),
  beforeLoad: requireCodeStage,
  component: TotpRoute,
});

function TotpRoute() {
  const { redirect } = Route.useSearch();
  return (
    <Suspense fallback={null}>
      <TotpPage redirect={redirect} />
    </Suspense>
  );
}
