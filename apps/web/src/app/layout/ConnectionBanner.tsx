import { WifiOffIcon } from 'lucide-react';

import { useConnectionStatus } from '@/shared/hooks/useServerEvents';

// Looks like the warning Banner but does not use it: Banner pulls Button and, with it, the Radix
// tooltip into the Painel bundle, which would go over its budget for a notice with no button.
export function ConnectionBanner() {
  const status = useConnectionStatus();
  if (status !== 'offline') return null;

  return (
    <div
      role="status"
      className="flex items-center gap-3 rounded-lg border border-l-4 border-state-busy bg-surface-2 p-card text-text-1"
    >
      <WifiOffIcon aria-hidden className="size-5 shrink-0 text-state-busy" />
      <p className="font-semibold">
        <span className="sr-only">Aviso: </span>
        Sem conexão com o servidor. Tentando reconectar…
      </p>
    </div>
  );
}
