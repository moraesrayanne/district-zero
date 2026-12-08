import { createFileRoute } from '@tanstack/react-router';

import { requireSession } from '@/app/guards/require-session';
import { PageHeader } from '@/app/layout/PageHeader';
import { ApiStatus } from '@/app/provisional/ApiStatus';

export const Route = createFileRoute('/')({
  staticData: { title: 'Painel', desktopOnly: false, layout: 'app' },
  beforeLoad: requireSession,
  component: PanelPage,
});

// Provisional: the real Painel (cards, power buttons, charts) comes with E5 and E9.
function PanelPage() {
  return (
    <>
      <PageHeader title="Boas-vindas, sobrevivente." />
      <section
        aria-label="Painel em construção"
        className="grid gap-2.5 rounded-lg border border-border bg-surface-2 p-(--dz-card-padding)"
      >
        <p className="text-[12.5px] font-medium text-text-muted">Painel</p>
        <p className="text-sm">A tela do Painel está em construção.</p>
        <ApiStatus />
      </section>
    </>
  );
}
