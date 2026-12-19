import { type FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { type ControllerPort } from '../../modules/server/ports';
import { type Clock } from '../clock';
import { type Config } from '../config';
import { type Logger } from '../logger';
import { createHttpControllerClient } from './http-client';

export { createHttpControllerClient, type HttpControllerClientOptions } from './http-client';

// The simulator never runs in production, so a startup of minutes can last seconds.
const SIMULATOR_SPEED = 10;

export interface ControllerAdapter {
  kind: 'real' | 'simulated';
  port: ControllerPort;
  // Routes that only exist for this adapter (the simulator's development route).
  routes: readonly FastifyPluginCallbackZod[];
}

// Chooses the implementation of the port from DZ_CONTROLLER_MODE. The simulator is loaded with
// a dynamic import: it is only executed in the simulated mode, which the configuration refuses
// in production.
export async function createControllerAdapter(
  config: Config,
  deps: { logger: Logger; clock: Clock },
): Promise<ControllerAdapter> {
  const { controller } = config;

  if (controller.mode === 'real') {
    const port = createHttpControllerClient({
      url: controller.url,
      secret: controller.secret,
      logger: deps.logger,
    });
    return { kind: 'real', port, routes: [] };
  }

  const { ControllerSimulator, createSimulatorRoutes } = await import('./simulator');
  const simulator = new ControllerSimulator({
    clock: deps.clock,
    scenario: controller.scenario,
    speed: SIMULATOR_SPEED,
  });
  return { kind: 'simulated', port: simulator, routes: [createSimulatorRoutes(simulator)] };
}
