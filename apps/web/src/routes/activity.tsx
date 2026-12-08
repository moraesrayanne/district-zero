import { createFileRoute } from '@tanstack/react-router';
import { Suspense } from 'react';

import { requireScreen } from '@/app/guards/require-screen';
import { requireSession } from '@/app/guards/require-session';
import { ActivityPage } from '@/features/activity';

function ActivityPageRoute() {
  return (
    <Suspense fallback={null}>
      <ActivityPage />
    </Suspense>
  );
}

export const Route = createFileRoute('/activity')({
  staticData: { title: 'Atividade', desktopOnly: true, layout: 'app' },
  // Outside the first version: while the screen is closed, the address leads back to the Painel.
  beforeLoad: async (context) => {
    requireScreen('activity');
    await requireSession(context);
  },
  component: ActivityPageRoute,
});
