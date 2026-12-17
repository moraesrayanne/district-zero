import { createFileRoute } from '@tanstack/react-router';
import { Suspense } from 'react';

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
  beforeLoad: async (context) => {
    await requireSession(context);
  },
  component: WorldRoute,
});
