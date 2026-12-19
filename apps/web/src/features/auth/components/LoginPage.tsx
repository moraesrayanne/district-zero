import { useRouterState } from '@tanstack/react-router';
import { useCallback, useEffect, useState } from 'react';

import { validLockedUntil } from '../lock-state';
import { AuthHeading } from './AuthHeading';
import { LockedNotice } from './LockedNotice';
import { LoginForm } from './LoginForm';

interface LoginPageProps {
  redirect: string | undefined;
  // The session ended by itself: the API (or a 401) sent the person here.
  expired: boolean;
}

export function LoginPage({ redirect, expired }: LoginPageProps) {
  const fromHistory = useRouterState({ select: (state) => state.location.state.lockedUntil });
  const [lockedUntil, setLockedUntil] = useState(() => validLockedUntil(fromHistory));
  const unlock = useCallback(() => {
    setLockedUntil(null);
  }, []);

  const locked = lockedUntil !== null;
  useEffect(() => {
    if (locked) document.querySelector<HTMLElement>('main h1')?.focus();
  }, [locked]);

  if (lockedUntil) {
    return (
      <>
        <AuthHeading
          icon="lock"
          title="Conta bloqueada por enquanto"
          description="Muitas tentativas erradas. O acesso volta sozinho."
        />
        <LockedNotice lockedUntil={lockedUntil} onElapsed={unlock} />
      </>
    );
  }

  return (
    <>
      {expired ? (
        <AuthHeading
          icon="clock"
          title="Sua sessão expirou"
          description="Por segurança, saímos depois de 30 dias sem uso. Entre de novo para continuar de onde parou."
        />
      ) : (
        <AuthHeading
          title="Entrar"
          description="Use o usuário e a senha que o administrador criou para você."
        />
      )}
      <LoginForm redirect={redirect} onLocked={setLockedUntil} />
    </>
  );
}
