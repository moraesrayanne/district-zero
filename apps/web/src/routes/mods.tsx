import { createFileRoute } from '@tanstack/react-router';
import { Suspense } from 'react';

import { requireScreen } from '@/app/guards/require-screen';
import { requireSession } from '@/app/guards/require-session';
import { ModsPage } from '@/features/mods';

function ModsRoute() {
  return (
    <Suspense fallback={null}>
      <ModsPage />
    </Suspense>
  );
}

export const Route = createFileRoute('/mods')({
  staticData: { title: 'Mods', desktopOnly: true, layout: 'app' },
  // Outside the first version: while the screen is closed, the address leads back to the Painel.
  beforeLoad: async (context) => {
    requireScreen('mods');
    await requireSession(context);
  },
  component: ModsRoute,
});
