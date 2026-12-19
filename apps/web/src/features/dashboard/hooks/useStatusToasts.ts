import { useEffect, useRef } from 'react';

import { toast } from '@/shared/ui/primitives/sonner';

import type { DashboardSnapshot } from '../types';

// The messages that tell what a transition did. They follow the state, not the click: the server
// can also turn on or off by the timer or from another administrator's screen.
export function useStatusToasts(snapshot: DashboardSnapshot | undefined) {
  const previous = useRef<DashboardSnapshot | undefined>(undefined);

  useEffect(() => {
    const before = previous.current;
    previous.current = snapshot;
    if (!before || !snapshot) return;

    if (before.status === 'starting' && snapshot.status === 'on') {
      const applied = before.pending.length;
      toast.success('Servidor ligado', {
        description: applied
          ? `${applied} ${applied > 1 ? 'mudanças aplicadas' : 'mudança aplicada'}.`
          : 'Pronto para jogar.',
      });
    }

    if (before.status === 'stopping' && snapshot.status === 'off') {
      toast.success('Servidor desligado', { description: 'O mundo foi salvo.' });
    }
  }, [snapshot]);
}
