import { AccountLockedDetails, type TotpEnrollment } from '@dz/shared';
import { useEffect, useState } from 'react';

import { ApiError } from '@/shared/api/errors';
import { useIsMobile } from '@/shared/hooks/useIsMobile';
import { Button } from '@/shared/ui/primitives/button';
import { buttonVariants } from '@/shared/ui/primitives/button-variants';
import { Skeleton } from '@/shared/ui/primitives/skeleton';

import { FIRST_ACCESS_TEXT } from '../messages';
import { ConfirmCodeForm } from './ConfirmCodeForm';
import { FormAlert } from './FormAlert';
import { ManualKey } from './ManualKey';
import { QrCode } from './QrCode';

export type TotpSetupPhase = 'scan' | 'confirm';

// The key lives only in this state: never in the query cache, the address or any storage.
type Enrollment =
  | { status: 'loading' }
  | { status: 'ready'; value: TotpEnrollment }
  | { status: 'failed'; expired: boolean; message: string }
  | { status: 'confirmed' };

interface TotpSetupProps {
  // Asks the API for the key to add to the authenticator (the same one while it has not expired).
  start: () => Promise<TotpEnrollment>;
  // Sends the code the app shows. Resolves when it was right.
  confirm: (code: string) => Promise<void>;
  // The code was right and the key is already gone from this screen.
  onConfirmed: () => void;
  onPhaseChange?: (phase: TotpSetupPhase) => void;
  // The account got locked by wrong codes (ISO time it ends) or the session ended meanwhile.
  onLocked?: (lockedUntil: string) => void;
  onSessionEnded?: () => void;
}

function failureOf(error: unknown): Enrollment {
  const expired = error instanceof ApiError && error.code === 'CONFLICT';
  const message = expired
    ? FIRST_ACCESS_TEXT.qrExpired
    : error instanceof ApiError
      ? error.message
      : 'Não foi possível gerar o QR code. Tente de novo.';
  return { status: 'failed', expired, message };
}

const STEPS = [
  'Abra o app autenticador (Google Authenticator, por exemplo).',
  'Toque em adicionar e leia o QR code.',
  'Sem câmera? Digite o código abaixo.',
];

// Registers the authenticator app: the QR code, the key to type when there is no camera, and then
// the code that proves it works. The first access and the Conta screen share it, each with its own
// routes, so the calls come in as properties.
export function TotpSetup({
  start,
  confirm,
  onConfirmed,
  onPhaseChange,
  onLocked,
  onSessionEnded,
}: TotpSetupProps) {
  const isMobile = useIsMobile();
  const [enrollment, setEnrollment] = useState<Enrollment>({ status: 'loading' });
  const [phase, setPhase] = useState<TotpSetupPhase>('scan');
  // A new number makes the effect ask again: "Gerar um novo QR code" and "Tentar de novo".
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let ignore = false;
    start().then(
      (value) => {
        if (!ignore) setEnrollment({ status: 'ready', value });
      },
      (error: unknown) => {
        if (!ignore) setEnrollment(failureOf(error));
      },
    );
    return () => {
      ignore = true;
    };
  }, [start, attempt]);

  function goTo(next: TotpSetupPhase) {
    setPhase(next);
    onPhaseChange?.(next);
  }

  function restart() {
    setEnrollment({ status: 'loading' });
    setAttempt((count) => count + 1);
    goTo('scan');
  }

  async function submitCode(code: string) {
    await confirm(code);
    setEnrollment({ status: 'confirmed' });
    onConfirmed();
  }

  // True when the error was dealt with here, so the form does not show a message of its own.
  function failCode(error: unknown): boolean {
    if (!(error instanceof ApiError)) return false;
    if (error.code === 'ACCOUNT_LOCKED' && onLocked) {
      const details = AccountLockedDetails.safeParse(error.details);
      if (!details.success) return false;
      onLocked(details.data.lockedUntil);
      return true;
    }
    if (error.code === 'UNAUTHORIZED' && onSessionEnded) {
      onSessionEnded();
      return true;
    }
    if (error.code !== 'CONFLICT') return false;
    setEnrollment(failureOf(error));
    goTo('scan');
    return true;
  }

  if (enrollment.status === 'confirmed') return null;

  if (enrollment.status === 'failed') {
    return (
      <div className="flex flex-col gap-3.5">
        <FormAlert>{enrollment.message}</FormAlert>
        <Button onClick={restart} className="h-11 w-full rounded-[9px] text-[14.5px]">
          {enrollment.expired ? 'Gerar um novo QR code' : 'Tentar de novo'}
        </Button>
      </div>
    );
  }

  if (phase === 'confirm') {
    return <ConfirmCodeForm onSubmit={submitCode} onFailure={failCode} />;
  }

  if (enrollment.status === 'loading') {
    return (
      <div className="flex flex-col gap-5">
        <p role="status" className="sr-only">
          Gerando o QR code
        </p>
        <Skeleton className="h-[168px] w-[168px] rounded-md" />
        <Skeleton className="h-11 rounded-[9px]" />
      </div>
    );
  }

  const { otpauthUri, secret } = enrollment.value;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col items-start gap-[18px] md:flex-row">
        <QrCode value={otpauthUri} />
        <div className="flex min-w-0 flex-col gap-2.5">
          <ol className="list-decimal pl-[18px] text-[13.5px] leading-[1.6] text-text-soft">
            {STEPS.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <ManualKey secret={secret} />
        </div>
      </div>
      {isMobile && (
        // The phone cannot read a QR code shown on its own screen: the link opens the app with
        // the account already filled in.
        <a
          href={otpauthUri}
          className={buttonVariants({
            variant: 'secondary',
            className: 'h-11 w-full rounded-[9px] text-[14.5px]',
          })}
        >
          Abrir no app autenticador
        </a>
      )}
      <Button
        onClick={() => {
          goTo('confirm');
        }}
        className="h-11 w-full rounded-[9px] text-[14.5px]"
      >
        Já adicionei, continuar
      </Button>
    </div>
  );
}
