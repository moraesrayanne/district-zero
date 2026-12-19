import { ErrorResponse } from '@dz/shared';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../../../app/http';
import { createFakeClock } from '../../clock';
import { createSimulatorRoutes } from './dev-routes';
import { ControllerSimulator } from './simulator';

function setup() {
  const clock = createFakeClock();
  const simulator = new ControllerSimulator({ clock, sleep: () => Promise.resolve() });
  const app = buildApp({ routes: [createSimulatorRoutes(simulator)] });
  const put = (payload: unknown) =>
    app.inject({ method: 'PUT', url: '/api/dev/simulator', payload: payload as object });
  return { app, simulator, clock, put };
}

describe('PUT /api/dev/simulator', () => {
  it('changes the scenario of the next start and answers 204', async () => {
    const { app, simulator, clock, put } = setup();

    const response = await put({ scenario: 'start_fail' });
    await simulator.start();
    clock.advance(1_000_000);

    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
    await expect(simulator.getState()).resolves.toMatchObject({ running: false, exitCode: 1 });
    await app.close();
  });

  it('resets the container when asked to', async () => {
    const { app, simulator, put } = setup();
    await simulator.start();

    const response = await put({ scenario: 'normal', reset: true });

    expect(response.statusCode).toBe(204);
    await expect(simulator.getState()).resolves.toMatchObject({ status: 'created' });
    await app.close();
  });

  it('keeps the container when reset is false or missing', async () => {
    const { app, simulator, put } = setup();
    await simulator.start();

    await put({ scenario: 'hang', reset: false });
    await put({ scenario: 'hang' });

    await expect(simulator.getState()).resolves.toMatchObject({ running: true });
    await app.close();
  });

  it.each([
    { scenario: 'explode' },
    { reset: true },
    { scenario: 'normal', extra: 1 },
    { scenario: 'normal', reset: 'yes' },
  ])('refuses %j with a validation error', async (body) => {
    const { app, put } = setup();

    const response = await put(body);

    expect(response.statusCode).toBe(400);
    expect(ErrorResponse.parse(response.json()).code).toBe('VALIDATION_ERROR');
    await app.close();
  });
});
