import type { EventEmitter } from 'node:events';

import type { Logger } from './logger';

export const SHUTDOWN_TIMEOUT_MS = 5000;

const SIGNALS = ['SIGTERM', 'SIGINT'] as const;

interface ShutdownOptions {
  timeoutMs?: number;
  exit?: (code: number) => void;
  signals?: Pick<EventEmitter, 'on'>;
}

// A stop already running in Docker keeps going if the controller leaves: the daemon runs it.
export function registerShutdown(
  target: { close(): Promise<void> },
  logger: Logger,
  {
    timeoutMs = SHUTDOWN_TIMEOUT_MS,
    exit = (code) => process.exit(code),
    signals = process,
  }: ShutdownOptions = {},
): void {
  let shuttingDown = false;

  async function shutdown(signal: string): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;

    logger.info('shutting down', { signal });
    const timer = setTimeout(() => {
      logger.error('shutdown timed out; forcing exit');
      exit(1);
    }, timeoutMs);
    timer.unref();

    try {
      await target.close();
    } catch (error) {
      clearTimeout(timer);
      logger.error('shutdown failed', { error: error instanceof Error ? error.name : 'unknown' });
      exit(1);
      return;
    }
    clearTimeout(timer);
    exit(0);
  }

  for (const signal of SIGNALS) signals.on(signal, () => void shutdown(signal));
}
