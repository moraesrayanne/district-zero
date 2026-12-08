import { createFileRoute } from '@tanstack/react-router';

import { requireSession } from '@/app/guards/require-session';
import { PlaceholderScreen } from '@/app/layout/PlaceholderScreen';

export const Route = createFileRoute('/world')({
  staticData: { title: 'Mundo', desktopOnly: true, layout: 'app' },
  beforeLoad: requireSession,
  component: WorldPage,
});

function WorldPage() {
  return <PlaceholderScreen>Tela do mundo em construção.</PlaceholderScreen>;
}
