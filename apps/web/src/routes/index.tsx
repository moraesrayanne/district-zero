import { createFileRoute } from '@tanstack/react-router';

import { requireSession } from '@/app/guards/require-session';
import { PlaceholderScreen } from '@/app/layout/PlaceholderScreen';
import { ApiStatus } from '@/app/provisional/ApiStatus';
import { TokenPreview } from '@/app/provisional/TokenPreview';

export const Route = createFileRoute('/')({
  staticData: { title: 'Painel', desktopOnly: false, layout: 'app' },
  beforeLoad: requireSession,
  component: PanelPage,
});

function PanelPage() {
  return (
    <>
      <PlaceholderScreen>Tela do Painel em construção.</PlaceholderScreen>
      <ApiStatus />
      <TokenPreview />
    </>
  );
}
