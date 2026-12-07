import { Link } from '@tanstack/react-router';
import { Monitor } from 'lucide-react';

import { PageTitle } from '@/shared/ui/PageTitle';

export const DESKTOP_ONLY_MESSAGE = 'Esta área só está disponível no computador';

export function DesktopOnlyNotice() {
  return (
    <>
      <Monitor aria-hidden className="size-10 text-text-2" />
      <PageTitle>{DESKTOP_ONLY_MESSAGE}</PageTitle>
      <p className="text-text-2">No celular, o Painel continua disponível.</p>
      <Link
        to="/"
        className="inline-block rounded-md bg-accent-solid px-3 py-2 font-medium text-accent-solid-fg"
      >
        Voltar ao Painel
      </Link>
    </>
  );
}
