import { createFileRoute } from '@tanstack/react-router';
import { Suspense } from 'react';

import { requireSession } from '@/app/guards/require-session';
import { PlayerHistoryPage } from '@/features/players-history';

function PlayerHistoryPageRoute() {
  return (
    <Suspense fallback={null}>
      <PlayerHistoryPage />
    </Suspense>
  );
}

export const Route = createFileRoute('/players/history')({
  staticData: { title: 'Histórico de jogadores', desktopOnly: true, layout: 'app' },
  beforeLoad: async (context) => {
    await requireSession(context);
  },
  component: PlayerHistoryPageRoute,
});
