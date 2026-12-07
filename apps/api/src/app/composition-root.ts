import { type ControllerPort } from '../modules/server/ports';
import { createControllerAdapter } from '../platform/controller-client';
import { type Config } from '../platform/config';
import { createSystemClock, type Clock } from '../platform/clock';
import { createLogger, type Logger } from '../platform/logger';
import { buildApp, type RoutePlugin } from './http';

export interface ModuleDeps {
  config: Config;
  logger: Logger;
  clock: Clock;
  controller: ControllerPort;
}

type ModuleFactory = (deps: ModuleDeps) => RoutePlugin;

// Each module adds a factory here; it receives the adapters and returns its routes.
const MODULES: readonly ModuleFactory[] = [];

// The only place that creates adapters and hands them to the modules, by hand and in order.
// Tests skip it and call buildApp with fakes.
export async function createApp(config: Config) {
  const logger = createLogger(config);
  const clock = createSystemClock();
  const controller = await createControllerAdapter(config, { logger, clock });

  const routes = [
    ...controller.routes,
    ...MODULES.map((createRoutes) =>
      createRoutes({ config, logger, clock, controller: controller.port }),
    ),
  ];
  return buildApp({ logger, routes });
}
