import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';

import { confirmFirstAccessTotp, startFirstAccessTotp } from '../api';
import { useFollowSession } from '../hooks/useFollowSession';
import { useLogout } from '../hooks/useLogout';
import { authKeys } from '../keys';
import { AuthHeading } from './AuthHeading';
import { FirstAccessSteps, type FirstAccessStage } from './FirstAccessSteps';
import { NewPasswordForm } from './NewPasswordForm';
import { TotpSetup } from './TotpSetup';

interface FirstAccessPageProps {
  step: string;
  redirect: string | undefined;
}

const HEADINGS = {
  password: {
    title: 'Crie sua senha',
    description: 'A senha temporária funcionou. Agora escolha uma senha só sua.',
  },
  scan: {
    title: 'Conecte o app autenticador',
    description: 'Ele gera o código de 6 dígitos que você vai usar sempre que entrar.',
  },
  confirm: {
    title: 'Confirme o código',
    description: 'Digite o código que o app mostra agora para ter certeza de que funcionou.',
  },
} as const;

type View = FirstAccessStage | 'done';

// Leaving in the middle (AUT-08) is always there; it is small, like "Voltar" of the code screen.
function SignOutButton() {
  const { signOut, isSigningOut } = useLogout();

  return (
    <button
      type="button"
      onClick={signOut}
      aria-disabled={isSigningOut || undefined}
      className="self-start py-1 text-[13px] font-medium text-text-muted hover:text-text"
    >
      Sair
    </button>
  );
}

export function FirstAccessPage({ step, redirect }: FirstAccessPageProps) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const followSession = useFollowSession(redirect);
  const [totpView, setTotpView] = useState<'scan' | 'confirm' | 'done'>('scan');
  const view: View = step === 'totp' ? totpView : 'password';

  // A new screen of the flow is a new page for whoever uses a screen reader: the focus goes to its
  // title. Not on the first load, and not on the code screen, where the field takes it.
  const shown = useRef(view);
  useEffect(() => {
    if (shown.current === view) return;
    shown.current = view;
    if (view !== 'confirm') document.querySelector<HTMLElement>('main h1')?.focus();
  }, [view]);

  const endSession = () => {
    void navigate({ to: '/login', search: { redirect, reason: 'expired' }, replace: true });
  };

  if (view === 'done') {
    return (
      <>
        <AuthHeading title="Tudo certo" />
        <p role="status" className="flex items-center gap-2.5 text-sm font-medium text-text-soft">
          <span
            aria-hidden
            className="size-[18px] animate-dz-spin rounded-full border-2 border-text border-r-transparent motion-reduce:animate-none"
          />
          Abrindo o Painel…
        </p>
      </>
    );
  }

  return (
    <>
      <FirstAccessSteps current={view} />
      <AuthHeading {...HEADINGS[view]} />
      {step === 'totp' ? (
        <TotpSetup
          start={startFirstAccessTotp}
          confirm={async (code) => {
            const session = await confirmFirstAccessTotp({ code });
            queryClient.setQueryData(authKeys.session, session);
          }}
          onPhaseChange={setTotpView}
          onConfirmed={() => {
            setTotpView('done');
            void navigate({ href: redirect ?? '/', replace: true });
          }}
          onLocked={(lockedUntil) => {
            void navigate({
              to: '/login',
              search: { redirect },
              state: { lockedUntil },
              replace: true,
            });
          }}
          onSessionEnded={endSession}
        />
      ) : (
        <NewPasswordForm
          redirect={redirect}
          onWrongStep={() => void followSession()}
          onSessionEnded={endSession}
        />
      )}
      <SignOutButton />
    </>
  );
}
