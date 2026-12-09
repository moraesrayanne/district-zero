import { createFileRoute } from '@tanstack/react-router';
import { Suspense } from 'react';

import { requireScreen } from '@/app/guards/require-screen';
import { requireSession } from '@/app/guards/require-session';
import { ModsPage, type ModsTab } from '@/features/mods';

interface ModsSearch {
  tab?: ModsTab;
}

function ModsRoute() {
  const { tab = 'workshop' } = Route.useSearch();
  const navigate = Route.useNavigate();

  return (
    <Suspense fallback={null}>
      <ModsPage
        tab={tab}
        onTabChange={(next) => {
          void navigate({ search: { tab: next }, replace: true });
        }}
      />
    </Suspense>
  );
}

export const Route = createFileRoute('/mods')({
  staticData: { title: 'Mods', desktopOnly: true, layout: 'app' },
  // Anything but a known tab is the Workshop, so a hand-typed address never breaks the screen.
  validateSearch: (search): ModsSearch => ({
    tab: search.tab === 'installed' || search.tab === 'workshop' ? search.tab : undefined,
  }),
  // Outside the first version: while the screen is closed, the address leads back to the Painel.
  beforeLoad: async (context) => {
    requireScreen('mods');
    await requireSession(context);
  },
  component: ModsRoute,
});
