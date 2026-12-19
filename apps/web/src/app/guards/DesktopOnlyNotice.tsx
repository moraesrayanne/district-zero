import { Link } from '@tanstack/react-router';

import { MonitorIcon } from '@/shared/ui/icons';
import { PageTitle } from '@/shared/ui/PageTitle';
import { buttonVariants } from '@/shared/ui/primitives/button-variants';

export const DESKTOP_ONLY_MESSAGE = 'Esta área só está disponível no computador';

// The phone's answer to a desktop-only route (DZ Painel Mobile, "desktopOnly").
export function DesktopOnlyNotice() {
  return (
    <div className="flex flex-1 flex-col justify-center gap-3.5 px-3 py-8">
      <span className="grid size-[52px] place-items-center rounded-[14px] border border-border bg-surface-2">
        <MonitorIcon />
      </span>
      <PageTitle className="leading-tight">{DESKTOP_ONLY_MESSAGE}</PageTitle>
      <p className="text-[15px] leading-[1.55] text-text-muted">
        Mods, Mundo, Atividade, Conta, Backups e Log precisam de tela grande. No celular você pode
        ver o Painel e ligar ou desligar o servidor.
      </p>
      <Link to="/" className={buttonVariants({ size: 'lg', className: 'mt-2 w-full' })}>
        Ir para o Painel
      </Link>
    </div>
  );
}
