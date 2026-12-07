import { createFileRoute } from '@tanstack/react-router';

import { requireSession } from '@/app/guards/require-session';
import { PlaceholderScreen } from '@/app/layout/PlaceholderScreen';

export const Route = createFileRoute('/account')({
  staticData: { title: 'Conta', desktopOnly: true, layout: 'app' },
  beforeLoad: requireSession,
  component: AccountPage,
});

function AccountPage() {
  return <PlaceholderScreen>Tela da conta em construção.</PlaceholderScreen>;
}
