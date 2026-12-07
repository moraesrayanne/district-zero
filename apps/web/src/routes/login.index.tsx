import { createFileRoute } from '@tanstack/react-router';

import { safeRedirect } from '@/app/guards/safe-redirect';
import { PlaceholderScreen } from '@/app/layout/PlaceholderScreen';

export const Route = createFileRoute('/login/')({
  staticData: { title: 'Entrar', desktopOnly: false, layout: 'bare' },
  // Where to go after the login; anything but an internal path is dropped.
  validateSearch: (search): { redirect?: string } => ({ redirect: safeRedirect(search.redirect) }),
  component: LoginPage,
});

function LoginPage() {
  return <PlaceholderScreen>Tela de login em construção.</PlaceholderScreen>;
}
