import { describe, expect, it } from 'vitest';
import { createFakeClock } from '../clock';
import { loadConfig } from '../config';
import { createCapturedLogger } from '../logger';
import { createControllerAdapter } from '.';
import { ControllerSimulator } from './simulator';

const SECRET = 'segredo-de-teste-com-mais-de-trinta-e-dois-caracteres';

function configOf(env: Record<string, string>) {
  const result = loadConfig({ NODE_ENV: 'test', ...env });
  if (!result.ok) throw new Error(result.problems.join('; '));
  return result.config;
}

const deps = () => ({
  logger: createCapturedLogger({ env: 'test', logLevel: 'silent' }).logger,
  clock: createFakeClock(),
});

describe('createControllerAdapter', () => {
  it('picks the simulator in simulated mode, with the configured scenario', async () => {
    const adapter = await createControllerAdapter(
      configOf({ DZ_CONTROLLER_MODE: 'simulated', DZ_SIMULATOR_SCENARIO: 'start_fail' }),
      deps(),
    );

    expect(adapter.kind).toBe('simulated');
    expect(adapter.port).toBeInstanceOf(ControllerSimulator);
    expect(adapter.routes).toHaveLength(1);
  });

  it('starts without the game in simulated mode, with the example log', async () => {
    const { port } = await createControllerAdapter(configOf({}), deps());

    await expect(port.start()).resolves.toEqual({ changed: true });
    await expect(port.getState()).resolves.toMatchObject({ running: true });
    const lines: string[] = [];
    for await (const entry of port.logs({ tail: 5, follow: false })) lines.push(entry.text);
    expect(lines.length).toBeGreaterThan(0);
  });

  it('picks the HTTP client in real mode, without the simulator route', async () => {
    const adapter = await createControllerAdapter(
      configOf({
        DZ_CONTROLLER_MODE: 'real',
        DZ_CONTROLLER_URL: 'http://127.0.0.1:1',
        DZ_CONTROLLER_SECRET: SECRET,
      }),
      deps(),
    );

    expect(adapter.kind).toBe('real');
    expect(adapter.port).not.toBeInstanceOf(ControllerSimulator);
    expect(adapter.routes).toEqual([]);
  });

  it('answers CONTROLLER_UNAVAILABLE on every operation when the real controller is down', async () => {
    const { port } = await createControllerAdapter(
      configOf({
        DZ_CONTROLLER_MODE: 'real',
        DZ_CONTROLLER_URL: 'http://127.0.0.1:1',
        DZ_CONTROLLER_SECRET: SECRET,
      }),
      deps(),
    );
    const calls = [
      () => port.getState(),
      () => port.getStats(),
      () => port.start(),
      () => port.stop(),
      () => port.restart(),
      async () => {
        for await (const entry of port.logs({ tail: 1, follow: false })) void entry;
      },
    ];

    for (const call of calls) {
      await expect(call()).rejects.toMatchObject({ code: 'CONTROLLER_UNAVAILABLE' });
    }
  });
});
