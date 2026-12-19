import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { useIsOperator } from '@/features/auth';
import { LockIcon } from '@/shared/ui/icons';
import { PageTitle } from '@/shared/ui/PageTitle';
import { buttonVariants } from '@/shared/ui/primitives/button-variants';

export const NO_ACCESS_MESSAGE = 'Seu perfil não tem acesso a esta área';

// An area only the Administrador uses. The Operador sees this in place of the screen, so the
// screen never runs and never asks the API for what it would refuse.
export function AdminOnly({ children }: { children: ReactNode }) {
  if (!useIsOperator()) return children;

  return (
    <div className="flex flex-1 flex-col justify-center gap-3.5 px-3 py-8 md:max-w-[520px]">
      <span className="grid size-[52px] place-items-center rounded-[14px] border border-border bg-surface-2">
        <LockIcon size={22} />
      </span>
      <PageTitle className="leading-tight">{NO_ACCESS_MESSAGE}</PageTitle>
      <p className="text-[15px] leading-[1.55] text-text-muted">
        Esta área é só do perfil Administrador. Você continua podendo ligar, desligar e reiniciar o
        servidor, e ver o Painel, os jogadores, a Atividade, os mods e o Mundo.
      </p>
      <Link to="/" className={buttonVariants({ size: 'lg', className: 'mt-2 w-fit' })}>
        Ir para o Painel
      </Link>
    </div>
  );
}
