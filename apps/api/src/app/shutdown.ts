import { type EventEmitter } from 'node:events';
import { type FastifyInstance } from 'fastify';

export const SHUTDOWN_TIMEOUT_MS = 10_000;

const SIGNALS = ['SIGTERM', 'SIGINT'] as const;

interface ShutdownOptions {
  timeoutMs?: number;
  exit?: (code: number) => void;
  signals?: Pick<EventEmitter, 'on'>;
}

// On SIGTERM or SIGINT the app closes (the onClose hooks release the database, the SSE streams
// and the timers). If that hangs, the process leaves by force once the limit passes.
export function registerShutdown(
  app: Pick<FastifyInstance, 'close' | 'log'>,
  {
    timeoutMs = SHUTDOWN_TIMEOUT_MS,
    exit = (code) => process.exit(code),
    signals = process,
  }: ShutdownOptions = {},
) {
  let shuttingDown = false;

  async function shutdown(signal: string) {
    if (shuttingDown) return;
    shuttingDown = true;

    app.log.info({ signal }, 'shutting down');
    const timer = setTimeout(() => {
      app.log.error('shutdown timed out; forcing exit');
      exit(1);
    }, timeoutMs);
    timer.unref();

    try {
      await app.close();
    } catch (error) {
      clearTimeout(timer);
      app.log.error({ err: error }, 'shutdown failed');
      exit(1);
      return;
    }
    clearTimeout(timer);
    exit(0);
  }

  for (const signal of SIGNALS) signals.on(signal, () => void shutdown(signal));
}
