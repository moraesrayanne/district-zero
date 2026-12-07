import { createFileRoute } from '@tanstack/react-router';

import { PlaceholderScreen } from '@/app/layout/PlaceholderScreen';

export const Route = createFileRoute('/activity')({
  staticData: { title: 'Atividade', desktopOnly: true, layout: 'app' },
  component: ActivityPage,
});

function ActivityPage() {
  return <PlaceholderScreen>Tela de atividade em construção.</PlaceholderScreen>;
}
