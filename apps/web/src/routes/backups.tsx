import { createFileRoute } from '@tanstack/react-router';
import { Suspense } from 'react';

import { AdminOnly } from '@/app/guards/AdminOnly';
import { requireSession } from '@/app/guards/require-session';
import { BackupsPage } from '@/features/backups';

function BackupsPageRoute() {
  return (
    <Suspense fallback={null}>
      <AdminOnly>
        <BackupsPage />
      </AdminOnly>
    </Suspense>
  );
}

export const Route = createFileRoute('/backups')({
  staticData: { title: 'Backups', desktopOnly: true, layout: 'app' },
  beforeLoad: async (context) => {
    await requireSession(context);
  },
  component: BackupsPageRoute,
});
