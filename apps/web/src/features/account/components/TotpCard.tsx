import { OkMarkIcon } from '@/shared/ui/icons';
import { Button } from '@/shared/ui/primitives/button';
import { toast } from '@/shared/ui/primitives/sonner';

import { AccountCard } from './AccountCard';

// Two-step verification (DZ Conta): whether it is on, and the way to set the app up again.
export function TotpCard({ configuredAt }: { configuredAt: string }) {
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
      <div className="grid grid-cols-[1fr_auto] items-center gap-3.5 px-[18px] py-3.5">
        <div>
          <p className="text-sm font-medium">App autenticador</p>
          <p className="text-[13px] text-text-muted">
            Configurado em {configuredAt} Troque se mudou de celular. Perdeu o celular? Outro
            administrador redefine o seu 2FA pelo servidor.
          </p>
        </div>
        <Button
          variant="secondary"
          className="px-3 py-[7px]"
          onClick={() => {
            toast.info('A configuração do app chega com a API da Conta.');
          }}
        >
          Configurar de novo
        </Button>
      </div>
    </AccountCard>
  );
}
