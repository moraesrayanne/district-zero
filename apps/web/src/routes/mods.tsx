import { createFileRoute } from '@tanstack/react-router';

import { PlaceholderScreen } from '@/app/layout/PlaceholderScreen';

export const Route = createFileRoute('/mods')({
  staticData: { title: 'Mods', desktopOnly: true, layout: 'app' },
  component: ModsPage,
});

function ModsPage() {
  return <PlaceholderScreen>Tela de mods em construção.</PlaceholderScreen>;
}
