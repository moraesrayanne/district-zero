import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from './http';
import { registerShutdown, SHUTDOWN_TIMEOUT_MS } from './shutdown';

afterEach(() => {
  vi.useRealTimers();
});

async function listeningApp() {
  const app = buildApp();
  const onClose = vi.fn();
  app.addHook('onClose', onClose);
  await app.listen({ port: 0, host: '127.0.0.1' });
  return { app, onClose };
}

function exitSpy() {
  let resolve!: (code: number) => void;
  const done = new Promise<number>((r) => (resolve = r));
  return { exit: vi.fn((code: number) => resolve(code)), done };
}

describe('registerShutdown', () => {
  it.each(['SIGTERM', 'SIGINT'])(
    'closes the app on %s, runs the onClose hooks and exits cleanly',
    async (signal) => {
      const { app, onClose } = await listeningApp();
      const signals = new EventEmitter();
      const { exit, done } = exitSpy();
      registerShutdown(app, { signals, exit });
      const started = Date.now();

      signals.emit(signal);

      expect(await done).toBe(0);
      expect(onClose).toHaveBeenCalledOnce();
      expect(app.server.listening).toBe(false);
      expect(Date.now() - started).toBeLessThan(SHUTDOWN_TIMEOUT_MS);
    },
  );

  it('closes only once when both signals arrive', async () => {
    const { app, onClose } = await listeningApp();
    const signals = new EventEmitter();
    const { exit, done } = exitSpy();
    registerShutdown(app, { signals, exit });

    signals.emit('SIGTERM');
    signals.emit('SIGINT');
    await done;

    expect(onClose).toHaveBeenCalledOnce();
    expect(exit).toHaveBeenCalledOnce();
  });

  it('exits with 1 when closing fails', async () => {
    const app = {
      log: { info: vi.fn(), error: vi.fn() },
      close: vi.fn(() => Promise.reject(new Error('cannot release the database'))),
    };
    const signals = new EventEmitter();
    const { exit, done } = exitSpy();
    registerShutdown(app as never, { signals, exit });

    signals.emit('SIGTERM');

    expect(await done).toBe(1);
    expect(app.log.error).toHaveBeenCalled();
  });

  it('forces the exit when closing takes longer than the limit', async () => {
    vi.useFakeTimers();
    const app = {
      log: { info: vi.fn(), error: vi.fn() },
      close: vi.fn(() => new Promise<void>(() => undefined)),
    };
    const signals = new EventEmitter();
    const exit = vi.fn();
    registerShutdown(app as never, { signals, exit });

    signals.emit('SIGTERM');
    await vi.advanceTimersByTimeAsync(SHUTDOWN_TIMEOUT_MS - 1);
    expect(exit).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(exit).toHaveBeenCalledWith(1);
  });
});
