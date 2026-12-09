import { createFileRoute } from '@tanstack/react-router';
import { Suspense } from 'react';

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
  beforeLoad: async (context) => {
    await requireSession(context);
  },
  component: ActivityPageRoute,
});
