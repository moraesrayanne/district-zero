import { createFileRoute } from '@tanstack/react-router';

import { safeRedirect } from '@/app/guards/safe-redirect';
import { PlaceholderScreen } from '@/app/layout/PlaceholderScreen';

export const Route = createFileRoute('/first-access/$step')({
  staticData: { title: 'Primeiro acesso', desktopOnly: false, layout: 'bare' },
  // The login brings the person here with the address they were going to.
  validateSearch: (search): { redirect?: string } => ({ redirect: safeRedirect(search.redirect) }),
  component: FirstAccessPage,
});

function FirstAccessPage() {
  const { step } = Route.useParams();
  return (
    <PlaceholderScreen>Tela do primeiro acesso em construção (etapa: {step}).</PlaceholderScreen>
  );
}
