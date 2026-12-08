import { useConnectionStatus } from '@/shared/hooks/useServerEvents';
import { Banner } from '@/shared/ui/Banner';
import { WifiOffIcon } from '@/shared/ui/icons';

// Specs: CONNECTION_LOST puts the panel in "offline", with a banner of its own, never "Desligado".
export function ConnectionBanner() {
  const status = useConnectionStatus();
  if (status !== 'offline') return null;

  return (
    <Banner
      tone="neutral"
      icon={<WifiOffIcon />}
      title="Sem comunicação com o servidor"
      description="Não dá para saber se ele está ligado ou desligado. Tentando de novo…"
    />
  );
}
