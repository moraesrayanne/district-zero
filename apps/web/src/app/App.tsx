import { HealthResponse } from '@dz/shared';
import { useEffect, useState } from 'react';

import { TokenPreview } from './TokenPreview';

type ApiState = 'checking' | 'available' | 'unavailable';

const LABELS: Record<ApiState, string> = {
  checking: 'verificando...',
  available: 'disponível',
  unavailable: 'indisponível',
};

const STATE_CLASSES: Record<ApiState, string> = {
  checking: 'text-state-busy',
  available: 'text-state-on',
  unavailable: 'text-state-failed',
};

const POLL_INTERVAL_MS = 5_000;

async function isApiAvailable(signal: AbortSignal): Promise<boolean> {
  try {
    const response = await fetch('/api/health', { signal });
    if (!response.ok) return false;
    return HealthResponse.safeParse(await response.json()).success;
  } catch {
    return false;
  }
}

export function App() {
  const [apiState, setApiState] = useState<ApiState>('checking');

  useEffect(() => {
    const controller = new AbortController();

    const check = async () => {
      const available = await isApiAvailable(controller.signal);
      if (controller.signal.aborted) return;
      setApiState(available ? 'available' : 'unavailable');
    };

    void check();
    const timer = setInterval(() => void check(), POLL_INTERVAL_MS);

    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, []);

  return (
    <main className="mx-auto max-w-3xl space-y-page p-page">
      <h1 className="text-2xl font-semibold">District Zero</h1>
      <p
        role="status"
        className={`flex w-fit items-center gap-2 rounded-md border bg-surface-1 p-card ${STATE_CLASSES[apiState]}`}
      >
        <span aria-hidden className="size-2 rounded-full bg-current" />
        API: {LABELS[apiState]}
      </p>
      <TokenPreview />
    </main>
  );
}
