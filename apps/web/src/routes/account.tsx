import { createFileRoute } from '@tanstack/react-router';
import { Suspense } from 'react';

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
  beforeLoad: async (context) => {
    await requireSession(context);
  },
  component: AccountPageRoute,
});
