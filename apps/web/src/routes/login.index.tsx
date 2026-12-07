import { createFileRoute } from '@tanstack/react-router';

import { PlaceholderScreen } from '@/app/layout/PlaceholderScreen';

export const Route = createFileRoute('/login/')({
  staticData: { title: 'Entrar', desktopOnly: false, layout: 'bare' },
  component: LoginPage,
});

function LoginPage() {
  return <PlaceholderScreen>Tela de login em construção.</PlaceholderScreen>;
}
