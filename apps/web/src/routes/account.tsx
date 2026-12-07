import { createFileRoute } from '@tanstack/react-router';

import { PlaceholderScreen } from '@/app/layout/PlaceholderScreen';

export const Route = createFileRoute('/account')({
  staticData: { title: 'Conta', desktopOnly: true, layout: 'app' },
  component: AccountPage,
});

function AccountPage() {
  return <PlaceholderScreen>Tela da conta em construção.</PlaceholderScreen>;
}
