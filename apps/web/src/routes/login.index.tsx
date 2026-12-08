import { createFileRoute } from '@tanstack/react-router';
import { Suspense } from 'react';

import { redirectIfSignedIn } from '@/app/guards/login-guards';
import { safeRedirect } from '@/app/guards/safe-redirect';
import { LoginPage } from '@/features/auth';

export const Route = createFileRoute('/login/')({
  staticData: { title: 'Entrar', desktopOnly: false, layout: 'bare' },
  // Where to go after the login (anything but an internal path is dropped) and why the person
  // is here: "expired" shows the notice of the session that ended.
  validateSearch: (search): { redirect?: string; reason?: 'expired' } => ({
    redirect: safeRedirect(search.redirect),
    reason: search.reason === 'expired' ? 'expired' : undefined,
  }),
  beforeLoad: redirectIfSignedIn,
  component: LoginRoute,
});

function LoginRoute() {
  const { redirect, reason } = Route.useSearch();
  return (
    <Suspense fallback={null}>
      <LoginPage redirect={redirect} expired={reason === 'expired'} />
    </Suspense>
  );
}
