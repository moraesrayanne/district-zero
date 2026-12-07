import { createFileRoute } from '@tanstack/react-router';

import { PlaceholderScreen } from '@/app/layout/PlaceholderScreen';

export const Route = createFileRoute('/login/2fa')({
  staticData: { title: 'Verificação em duas etapas', desktopOnly: false, layout: 'bare' },
  component: TwoFactorPage,
});

function TwoFactorPage() {
  return <PlaceholderScreen>Tela do código de verificação em construção.</PlaceholderScreen>;
}
