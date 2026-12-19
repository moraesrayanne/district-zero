import { type FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { SIMULATOR_SCENARIOS } from '../../config';
import { type ControllerSimulator } from './simulator';

export const SimulatorCommand = z.strictObject({
  scenario: z.enum(SIMULATOR_SCENARIOS),
  reset: z.boolean().optional(),
});

// Registered only when the simulator is the controller, so it does not exist in production.
// The end-to-end tests and `yarn dev` use it to change the scenario while the API is running.
export function createSimulatorRoutes(simulator: ControllerSimulator): FastifyPluginCallbackZod {
  return (app, _options, done) => {
    app.put(
      '/api/dev/simulator',
      { schema: { body: SimulatorCommand }, config: { permission: 'admin' } },
      (request, reply) => {
        const { scenario, reset } = request.body;
        if (reset) simulator.reset();
        simulator.setScenario(scenario);
        return reply.status(204).send();
      },
    );
    done();
  };
}
