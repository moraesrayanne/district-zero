import { createFileRoute } from '@tanstack/react-router';
import { Suspense } from 'react';

import { requireSession } from '@/app/guards/require-session';
import { ModsPage, parseModsSearch } from '@/features/mods';

function ModsRoute() {
  return (
    <Suspense fallback={null}>
      <ModsPage />
    </Suspense>
  );
}

export const Route = createFileRoute('/mods')({
  staticData: { title: 'Mods', desktopOnly: true, layout: 'app' },
  // Anything that does not fit falls to the default (the Workshop, the first page), so an address
  // typed by hand or kept from an older version never breaks the screen.
  validateSearch: parseModsSearch,
  beforeLoad: async (context) => {
    await requireSession(context);
  },
  component: ModsRoute,
});
