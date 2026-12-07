import { type Config } from '../platform/config';
import { createSystemClock, type Clock } from '../platform/clock';
import { createLogger, type Logger } from '../platform/logger';
import { buildApp, type RoutePlugin } from './http';

export interface ModuleDeps {
  config: Config;
  logger: Logger;
  clock: Clock;
}

type ModuleFactory = (deps: ModuleDeps) => RoutePlugin;

// Each module adds a factory here; it receives the adapters and returns its routes.
const MODULES: readonly ModuleFactory[] = [];

// The only place that creates adapters and hands them to the modules, by hand and in order.
// Tests skip it and call buildApp with fakes.
export function createApp(config: Config) {
  const logger = createLogger(config);
  const clock = createSystemClock();

  const routes = MODULES.map((createRoutes) => createRoutes({ config, logger, clock }));
  return buildApp({ logger, routes });
}
