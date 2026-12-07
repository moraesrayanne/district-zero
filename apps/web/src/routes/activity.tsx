import { createFileRoute } from '@tanstack/react-router';

import { requireSession } from '@/app/guards/require-session';
import { PlaceholderScreen } from '@/app/layout/PlaceholderScreen';

export const Route = createFileRoute('/activity')({
  staticData: { title: 'Atividade', desktopOnly: true, layout: 'app' },
  beforeLoad: requireSession,
  component: ActivityPage,
});

function ActivityPage() {
  return <PlaceholderScreen>Tela de atividade em construção.</PlaceholderScreen>;
}
