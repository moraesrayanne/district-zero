import { Button } from '@/shared/ui/primitives/button';
import { toast } from '@/shared/ui/primitives/sonner';

import { useAccountActions } from '../hooks/useAccount';
import type { AccountSession, DeviceKind } from '../types';

import { AccountCard } from './AccountCard';

const DEVICE_PATHS: Record<DeviceKind, string> = {
  desktop: 'M3 4.5h18v11H3zM8.5 19.5h7M12 15.5v4',
  phone: 'M7 2.5h10v19H7zM11 18.5h2',
};

function SessionRow({
  session,
  onEnd,
}: {
  session: AccountSession;
  onEnd: (session: AccountSession) => void;
}) {
  return (
    <li className="grid grid-cols-[36px_1fr_auto] items-center gap-3.5 border-b border-divider px-[18px] py-[13px]">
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
          <path d={DEVICE_PATHS[session.deviceKind]} />
        </svg>
      </span>
      <div>
        <p className="flex items-center gap-2 text-sm font-medium">
          {session.device}
          {session.current && (
            <span className="rounded-pill border border-border-hover px-[7px] py-px text-[11.5px] font-medium text-text-soft">
              Esta sessão
            </span>
          )}
        </p>
        <p className="text-[12.5px] text-text-muted">
          {session.lastSeen} · {session.place}
        </p>
      </div>
      {!session.current && (
        <Button
          variant="ghost"
          aria-label={`Encerrar a sessão de ${session.device}`}
          className="px-2.5 py-1.5"
          onClick={() => {
            onEnd(session);
          }}
        >
          Encerrar
        </Button>
      )}
    </li>
  );
}

// Active sessions (DZ Conta): where the account is signed in, with a way to end one or all the
// others. The one in use cannot be ended here: that is what Sair is for.
export function SessionsCard({ sessions }: { sessions: AccountSession[] }) {
  const { endSession, endOtherSessions } = useAccountActions();
  const hasOthers = sessions.some((session) => !session.current);

  return (
    <AccountCard
      id="conta-sessoes"
      title="Sessões"
      description="Onde sua conta está conectada. Sessões saem sozinhas após 30 dias sem uso."
      aside={
        <Button
          variant="danger"
          className="px-3 py-[7px]"
          loading={endOtherSessions.isPending}
          aria-disabled={!hasOthers || undefined}
          onClick={() => {
            endOtherSessions.mutate(undefined, {
              onSuccess: () => {
                toast.success('As outras sessões foram encerradas');
              },
            });
          }}
        >
          Encerrar as outras
        </Button>
      }
    >
      <ul>
        {sessions.map((session) => (
          <SessionRow
            key={session.id}
            session={session}
            onEnd={({ id, device }) => {
              endSession.mutate(id, {
                onSuccess: () => {
                  toast.success(`Sessão de ${device} encerrada`);
                },
              });
            }}
          />
        ))}
      </ul>
    </AccountCard>
  );
}
