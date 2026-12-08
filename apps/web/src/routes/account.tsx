import { createFileRoute } from '@tanstack/react-router';
import { Suspense } from 'react';

import { requireScreen } from '@/app/guards/require-screen';
import { requireSession } from '@/app/guards/require-session';
import { AccountPage } from '@/features/account';

function AccountPageRoute() {
  return (
    <Suspense fallback={null}>
      <AccountPage />
    </Suspense>
  );
}

export const Route = createFileRoute('/account')({
  staticData: { title: 'Conta', desktopOnly: true, layout: 'app' },
  // Outside the first version: while the screen is closed, the address leads back to the Painel.
  beforeLoad: async (context) => {
    requireScreen('account');
    await requireSession(context);
  },
  component: AccountPageRoute,
});
