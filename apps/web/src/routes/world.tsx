import { createFileRoute } from '@tanstack/react-router';
import { Suspense } from 'react';

import { requireScreen } from '@/app/guards/require-screen';
import { requireSession } from '@/app/guards/require-session';
import { WorldPage } from '@/features/world';

function WorldRoute() {
  return (
    <Suspense fallback={null}>
      <WorldPage />
    </Suspense>
  );
}

export const Route = createFileRoute('/world')({
  staticData: { title: 'Mundo', desktopOnly: true, layout: 'app' },
  // Outside the first version: while the screen is closed, the address leads back to the Painel.
  beforeLoad: async (context) => {
    requireScreen('world');
    await requireSession(context);
  },
  component: WorldRoute,
});
