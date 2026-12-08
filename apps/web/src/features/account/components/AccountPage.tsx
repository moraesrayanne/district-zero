import { lazy, Suspense } from 'react';

import { PageHeader } from '@/app/layout/PageHeader';
import { EmptyState } from '@/shared/ui/EmptyState';
import { Button } from '@/shared/ui/primitives/button';
import { Skeleton } from '@/shared/ui/primitives/skeleton';

import { useAccountOverview } from '../hooks/useAccount';

import { PasswordCard } from './PasswordCard';
import { SessionsCard } from './SessionsCard';
import { TotpCard } from './TotpCard';

// The picker of sample states is for development: the condition stays inline, so the build drops
// the import (and the scenarios) in production.
const ScenarioPicker = import.meta.env.DEV ? lazy(() => import('../dev/ScenarioPicker')) : null;

function AccountSkeleton() {
  return (
    <div role="status" aria-label="Carregando a conta" className="flex flex-col gap-[22px]">
      <Skeleton className="h-[278px] rounded-lg" />
      <Skeleton className="h-[128px] rounded-lg" />
      <Skeleton className="h-[220px] rounded-lg" />
    </div>
  );
}

// The Conta screen (DZ Conta): password, two-step verification and sessions. Whether the data is
// the sample or the real server is not its business.
export function AccountPage() {
  const overview = useAccountOverview();
  const { data } = overview;

  return (
    <>
      <PageHeader eyebrow={data ? `${data.username} · ${data.role}` : 'Sua conta'} title="Conta" />
      <div className="flex max-w-[820px] flex-col gap-[22px]">
        {overview.isError && (
          <EmptyState
            title="Não foi possível carregar a conta"
            description="Não deu para ler os dados da conta agora. Tente de novo em instantes."
            actions={
              <Button
                variant="secondary"
                onClick={() => {
                  void overview.refetch();
                }}
              >
                Tentar de novo
              </Button>
            }
          />
        )}
        {!data && !overview.isError && <AccountSkeleton />}
        {data && (
          <>
            <PasswordCard changedAt={data.passwordChangedAt} />
            <TotpCard configuredAt={data.totpConfiguredAt} />
            <SessionsCard sessions={data.sessions} />
          </>
        )}
      </div>
      {ScenarioPicker && (
        <Suspense fallback={null}>
          <ScenarioPicker />
        </Suspense>
      )}
    </>
  );
}
