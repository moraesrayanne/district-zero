import { type TotpEnrollment } from '@dz/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

import { PasswordConfirmDialog, TotpSetup } from '@/features/auth';
import { ApiError } from '@/shared/api/errors';
import { OkMarkIcon } from '@/shared/ui/icons';
import { Button } from '@/shared/ui/primitives/button';
import { toast } from '@/shared/ui/primitives/sonner';

import { confirmTotpChange, startTotpChange } from '../api';
import { useRefreshSessions } from '../hooks/useSessions';

import { AccountCard } from './AccountCard';

interface TotpCardProps {
  // The account got locked by wrong passwords or codes (ISO time it ends).
  onLocked: (lockedUntil: string) => void;
}

interface NewAuthenticatorProps {
  enrollment: TotpEnrollment;
  onDone: () => void;
  onLocked: (lockedUntil: string) => void;
  // The key was too old: the person has to confirm the password again to get another.
  onExpired: () => void;
}

// The key and the code of the new authenticator. Cancelling changes nothing on the server: the key
// waits there until it expires, and the old authenticator keeps working.
function NewAuthenticator({ enrollment, onDone, onLocked, onExpired }: NewAuthenticatorProps) {
  const refreshSessions = useRefreshSessions();
  const containerRef = useRef<HTMLDivElement>(null);
  const start = useCallback(() => Promise.resolve(enrollment), [enrollment]);

  useEffect(() => {
    containerRef.current?.focus();
  }, []);

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      role="group"
      aria-label="Novo app autenticador"
      className="flex max-w-[460px] flex-col gap-3.5 px-[18px] py-4 outline-none"
    >
      <TotpSetup
        start={start}
        confirm={async (code) => {
          try {
            await confirmTotpChange({ code });
          } catch (error) {
            if (error instanceof ApiError && error.code === 'CONFLICT') onExpired();
            throw error;
          }
        }}
        onConfirmed={() => {
          onDone();
          toast.success('Autenticador trocado. As outras sessões foram encerradas.');
          void refreshSessions();
        }}
        onLocked={(lockedUntil) => {
          onDone();
          onLocked(lockedUntil);
        }}
      />
      <Button variant="ghost" className="self-start" onClick={onDone}>
        Cancelar
      </Button>
    </div>
  );
}

// Two-step verification (DZ Conta): the way to set the authenticator app up again. The password
// comes first (AUT-07); the new key then lives only in this state, and goes away when the code is
// confirmed, when the person cancels or when the screen closes. Until the code is right, the old
// authenticator keeps working.
export function TotpCard({ onLocked }: TotpCardProps) {
  const [asking, setAsking] = useState(false);
  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null);
  return (
    <AccountCard
      id="conta-2fa"
      title="Verificação em duas etapas"
      description="Código de 6 dígitos de um app autenticador, como o Google Authenticator."
      asideAlign="start"
      aside={
        <span className="inline-flex items-center gap-1.5 rounded-pill bg-state-on/12 px-2.5 py-1 text-[12.5px] font-semibold text-state-on-fg">
          <OkMarkIcon size={11} />
          Ativa
        </span>
      }
    >
      {enrollment ? (
        <NewAuthenticator
          enrollment={enrollment}
          onDone={() => {
            setEnrollment(null);
          }}
          onLocked={onLocked}
          onExpired={() => {
            setEnrollment(null);
            toast.info('O QR code venceu. Confirme a senha de novo para gerar outro.');
            setAsking(true);
          }}
        />
      ) : (
        <div className="grid grid-cols-[1fr_auto] items-center gap-3.5 px-[18px] py-3.5">
          <div>
            <p className="text-sm font-medium">App autenticador</p>
            <p className="text-[13px] text-text-muted">
              Troque se mudou de celular. O app antigo continua valendo até o código do novo ser
              confirmado. Perdeu o celular? Outro administrador redefine o seu 2FA pelo servidor.
            </p>
          </div>
          <Button
            variant="secondary"
            className="px-3 py-[7px]"
            onClick={() => {
              setAsking(true);
            }}
          >
            Reconfigurar
          </Button>
        </div>
      )}

      <PasswordConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Confirme sua senha"
        description="Para trocar o app autenticador, digite sua senha. O app atual só deixa de valer quando o código do novo for confirmado."
        confirmLabel="Continuar"
        onConfirm={async (password) => {
          setEnrollment(await startTotpChange({ password }));
        }}
        onLocked={onLocked}
      />
    </AccountCard>
  );
}
