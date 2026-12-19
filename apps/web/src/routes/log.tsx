import { createFileRoute } from '@tanstack/react-router';
import { Suspense } from 'react';

import { AdminOnly } from '@/app/guards/AdminOnly';
import { requireSession } from '@/app/guards/require-session';
import { LogPage } from '@/features/log';

function LogPageRoute() {
  return (
    <Suspense fallback={null}>
      <AdminOnly>
        <LogPage />
      </AdminOnly>
    </Suspense>
  );
}

export const Route = createFileRoute('/log')({
  staticData: { title: 'Log', desktopOnly: true, layout: 'app' },
  beforeLoad: async (context) => {
    await requireSession(context);
  },
  component: LogPageRoute,
});
