import { IP_RETENTION_DAYS, type SessionInfo } from '@dz/shared';
import { useState } from 'react';

import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { Button } from '@/shared/ui/primitives/button';
import { toast } from '@/shared/ui/primitives/sonner';
import { Skeleton } from '@/shared/ui/primitives/skeleton';
import { formatDateTime, formatRelative } from '@/shared/utils/datetime';

import { revokeOtherSessions } from '../api';
import { useAccountSessions, useRefreshSessions } from '../hooks/useSessions';

import { AccountCard } from './AccountCard';

const UNKNOWN = 'Outro';

const DEVICE_PATHS = {
  desktop: 'M3 4.5h18v11H3zM8.5 19.5h7M12 15.5v4',
  phone: 'M7 2.5h10v19H7zM11 18.5h2',
} as const;

// "Chrome no Windows": the API says "Outro" for what it does not recognise.
function deviceLabel({ browser, os }: Pick<SessionInfo, 'browser' | 'os'>): string {
  if (browser === UNKNOWN && os === UNKNOWN) return 'Navegador desconhecido';
  if (os === UNKNOWN) return browser;
  return browser === UNKNOWN ? `Navegador desconhecido no ${os}` : `${browser} no ${os}`;
}

const isPhone = ({ os }: Pick<SessionInfo, 'os'>) => os === 'Android' || os === 'iOS';

function SessionRow({ session }: { session: SessionInfo }) {
  const label = deviceLabel(session);

  return (
    <li className="grid grid-cols-[36px_1fr] items-center gap-3.5 border-b border-divider px-[18px] py-[13px]">
      <span className="grid size-[34px] place-items-center rounded-[8px] bg-surface-3">
        <svg
          aria-hidden
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinejoin="round"
        >
          <path d={DEVICE_PATHS[isPhone(session) ? 'phone' : 'desktop']} />
        </svg>
      </span>
      <div>
        <p className="flex items-center gap-2 text-sm font-medium">
          {label}
          {session.current && (
            <span className="rounded-pill border border-border-hover px-[7px] py-px text-[11.5px] font-medium text-text-soft">
              Esta sessão
            </span>
          )}
        </p>
        <p className="text-[12.5px] text-text-muted">
          Entrou em {formatDateTime(session.createdAt)} · último uso{' '}
          <span title={formatDateTime(session.lastUsedAt)}>
            {formatRelative(session.lastUsedAt)}
          </span>
        </p>
      </div>
    </li>
  );
}

function SessionsBody() {
  const sessions = useAccountSessions();

  if (sessions.isError) {
    return (
      <div className="flex items-center gap-3.5 px-[18px] py-4">
        <p role="alert" className="flex-1 text-[13px] text-text-muted">
          Não foi possível carregar as sessões. Tente de novo em instantes.
        </p>
        <Button
          variant="secondary"
          onClick={() => {
            void sessions.refetch();
          }}
        >
          Tentar de novo
        </Button>
      </div>
    );
  }
  if (!sessions.data) {
    return (
      <div
        role="status"
        aria-label="Carregando as sessões"
        className="flex flex-col gap-2 p-[18px]"
      >
        <Skeleton className="h-[42px] rounded-md" />
        <Skeleton className="h-[42px] rounded-md" />
      </div>
    );
  }

  return (
    <ul aria-label="Sessões abertas">
      {sessions.data.sessions.map((session) => (
        <SessionRow key={session.id} session={session} />
      ))}
    </ul>
  );
}

// Active sessions (DZ Conta): where the account is signed in, and the way to end all the others
// at once. The one in use cannot be ended here: that is what Sair is for.
export function SessionsCard() {
  const sessions = useAccountSessions();
  const refreshSessions = useRefreshSessions();
  const [confirming, setConfirming] = useState(false);
  const hasOthers = sessions.data?.sessions.some((session) => !session.current) ?? false;

  return (
    <AccountCard
      id="conta-sessoes"
      title="Sessões"
      description="Onde sua conta está conectada. Sessões saem sozinhas após 30 dias sem uso."
      aside={
        <Button
          variant="danger"
          className="px-3 py-[7px]"
          disabledReason={
            sessions.data && !hasOthers ? 'Não há outras sessões abertas.' : undefined
          }
          aria-disabled={!sessions.data || undefined}
          onClick={() => {
            setConfirming(true);
          }}
        >
          Encerrar as outras sessões
        </Button>
      }
    >
      <SessionsBody />
      <p className="px-[18px] py-3 text-[12.5px] text-text-muted">
        O endereço IP de cada ação é registrado e guardado por {IP_RETENTION_DAYS} dias. Ele não
        aparece nesta tela.
      </p>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        tone="danger"
        title="Encerrar as outras sessões?"
        description="Todos os outros navegadores onde você entrou saem agora e precisam entrar de novo. Esta sessão continua aberta."
        confirmLabel="Encerrar as outras"
        onConfirm={async () => {
          const { revoked } = await revokeOtherSessions();
          void refreshSessions();
          toast.success(
            revoked === 1 ? '1 outra sessão encerrada' : `${revoked} outras sessões encerradas`,
          );
        }}
      />
    </AccountCard>
  );
}
