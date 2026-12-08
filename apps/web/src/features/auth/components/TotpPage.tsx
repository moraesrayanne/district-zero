import { useNavigate } from '@tanstack/react-router';

import { AuthHeading } from './AuthHeading';
import { TotpForm } from './TotpForm';

export function TotpPage({ redirect }: { redirect: string | undefined }) {
  const navigate = useNavigate();

  return (
    <>
      <AuthHeading
        title="Verificação em duas etapas"
        description="Digite o código de 6 dígitos que aparece no seu app autenticador."
      />
      <TotpForm
        redirect={redirect}
        onLocked={(lockedUntil) => {
          void navigate({
            to: '/login',
            search: { redirect },
            state: { lockedUntil },
            replace: true,
          });
        }}
        onExpired={() => {
          void navigate({ to: '/login', search: { redirect, reason: 'expired' }, replace: true });
        }}
      />
    </>
  );
}
