import { createFileRoute } from '@tanstack/react-router';

import { PlaceholderScreen } from '@/app/layout/PlaceholderScreen';

export const Route = createFileRoute('/first-access/$step')({
  staticData: { title: 'Primeiro acesso', desktopOnly: false, layout: 'bare' },
  component: FirstAccessPage,
});

function FirstAccessPage() {
  const { step } = Route.useParams();
  return (
    <PlaceholderScreen>Tela do primeiro acesso em construção (etapa: {step}).</PlaceholderScreen>
  );
}
