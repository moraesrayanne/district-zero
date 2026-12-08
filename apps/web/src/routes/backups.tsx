import { createFileRoute } from '@tanstack/react-router';
import { Suspense } from 'react';

import { requireScreen } from '@/app/guards/require-screen';
import { requireSession } from '@/app/guards/require-session';
import { BackupsPage } from '@/features/backups';

function BackupsPageRoute() {
  return (
    <Suspense fallback={null}>
      <BackupsPage />
    </Suspense>
  );
}

export const Route = createFileRoute('/backups')({
  staticData: { title: 'Backups', desktopOnly: true, layout: 'app' },
  // Outside the first version: while the screen is closed, the address leads back to the Painel.
  beforeLoad: async (context) => {
    requireScreen('backups');
    await requireSession(context);
  },
  component: BackupsPageRoute,
});
