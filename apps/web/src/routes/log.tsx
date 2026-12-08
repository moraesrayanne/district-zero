import { createFileRoute } from '@tanstack/react-router';
import { Suspense } from 'react';

import { requireScreen } from '@/app/guards/require-screen';
import { requireSession } from '@/app/guards/require-session';
import { LogPage } from '@/features/log';

function LogPageRoute() {
  return (
    <Suspense fallback={null}>
      <LogPage />
    </Suspense>
  );
}

export const Route = createFileRoute('/log')({
  staticData: { title: 'Log', desktopOnly: true, layout: 'app' },
  // Outside the first version: while the screen is closed, the address leads back to the Painel.
  beforeLoad: async (context) => {
    requireScreen('log');
    await requireSession(context);
  },
  component: LogPageRoute,
});
