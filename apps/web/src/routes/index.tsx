import { createFileRoute } from '@tanstack/react-router';
import { Suspense } from 'react';

import { requireSession } from '@/app/guards/require-session';
import { DashboardPage } from '@/features/dashboard';

function PainelRoute() {
  return (
    <Suspense fallback={null}>
      <DashboardPage />
    </Suspense>
  );
}

export const Route = createFileRoute('/')({
  staticData: { title: 'Painel', desktopOnly: false, layout: 'app' },
  beforeLoad: requireSession,
  component: PainelRoute,
});
