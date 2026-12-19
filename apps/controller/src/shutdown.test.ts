import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';

import { describe, expect, it, vi } from 'vitest';

import { createLogger } from './logger';
import { registerShutdown } from './shutdown';
import { TEST_SECRET } from './test-support/constants';
import { open } from './test-support/http-client';

const APP_DIR = fileURLToPath(new URL('..', import.meta.url));
const silent = createLogger('silent');

describe('registerShutdown', () => {
  function setup(close: () => Promise<void>, timeoutMs = 50) {
    const signals = new EventEmitter();
    const exit = vi.fn<(code: number) => void>();
    registerShutdown({ close }, silent, { signals, exit, timeoutMs });
    return { signals, exit };
  }

  it.each(['SIGTERM', 'SIGINT'])('closes and exits 0 on %s', async (signal) => {
    const close = vi.fn(() => Promise.resolve());
    const { signals, exit } = setup(close);

    signals.emit(signal);

    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
    expect(close).toHaveBeenCalledOnce();
  });

  it('closes only once when signals repeat', async () => {
    const close = vi.fn(() => Promise.resolve());
    const { signals, exit } = setup(close);

    signals.emit('SIGTERM');
    signals.emit('SIGINT');

    await vi.waitFor(() => expect(exit).toHaveBeenCalled());
    expect(close).toHaveBeenCalledOnce();
  });

  it('forces exit 1 when the close hangs', async () => {
    const { signals, exit } = setup(() => new Promise<void>(() => undefined));

    signals.emit('SIGTERM');

    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));
  });

  it('exits 1 when the close fails', async () => {
    const { signals, exit } = setup(() => Promise.reject(new Error('nope')));

    signals.emit('SIGTERM');

    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));
  });
});

describe('controller process', () => {
  it('exits with code 1 and names the missing variable', async () => {
    const env = { ...process.env };
    delete env.DZ_CONTROLLER_SECRET;
    const child = spawn(process.execPath, ['--import', 'tsx', 'src/main.ts'], {
      cwd: APP_DIR,
      env,
    });
    let stderr = '';
    child.stderr.on('data', (chunk) => (stderr += String(chunk)));

    const code = await new Promise((resolve) => child.once('exit', resolve));

    expect(code).toBe(1);
    expect(stderr).toContain('DZ_CONTROLLER_SECRET');
  });

  // Windows has no SIGTERM: kill() ends the process without running the handler.
  it.skipIf(process.platform === 'win32')(
    'leaves in under 5 s on SIGTERM with a log stream open',
    async () => {
      const child = spawn(
        process.execPath,
        ['--import', 'tsx', 'src/test-support/shutdown-fixture.ts'],
        { cwd: APP_DIR, stdio: ['ignore', 'pipe', 'inherit'] },
      );
      const port = await new Promise<number>((resolve) => {
        child.stdout.on('data', (chunk) => {
          const match = /listening (\d+)/.exec(String(chunk));
          if (match?.[1]) resolve(Number(match[1]));
        });
      });
      const stream = await open(port, '/logs?follow=true', {
        headers: { authorization: `Bearer ${TEST_SECRET}` },
      });
      await new Promise((resolve) => stream.once('data', resolve));
      const exited = new Promise<number | null>((resolve) => child.once('exit', resolve));

      const startedAt = performance.now();
      child.kill('SIGTERM');
      const code = await exited;

      expect(code).toBe(0);
      expect(performance.now() - startedAt).toBeLessThan(5000);
    },
    15_000,
  );
});
