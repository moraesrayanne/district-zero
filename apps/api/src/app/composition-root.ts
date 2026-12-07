import path from 'node:path';
import { createEventsRoutes } from '../modules/events/routes';
import { type ControllerPort } from '../modules/server/ports';
import { createControllerAdapter } from '../platform/controller-client';
import { type Config } from '../platform/config';
import { createSystemClock, type Clock } from '../platform/clock';
import { DATABASE_FILE, openDatabase, type Db } from '../platform/db';
import { EventBus } from '../platform/events';
import { createLogger, type Logger } from '../platform/logger';
import { buildApp, type RoutePlugin } from './http';

export interface ModuleDeps {
  config: Config;
  logger: Logger;
  clock: Clock;
  db: Db;
  events: EventBus;
  controller: ControllerPort;
}

type ModuleFactory = (deps: ModuleDeps) => RoutePlugin;

// Each module adds a factory here; it receives the adapters and returns its routes.
const MODULES: readonly ModuleFactory[] = [createEventsRoutes];

// The only place that creates adapters and hands them to the modules, by hand and in order.
// Tests skip it and call buildApp with fakes.
export async function createApp(config: Config) {
  const logger = createLogger(config);
  const clock = createSystemClock();
  // Migrated before anything else is built, so a bad database stops the start before a port opens.
  const database = openDatabase(path.join(config.dirs.data, DATABASE_FILE), { clock, logger });
  const events = new EventBus({
    onListenerError: (error) => logger.error({ err: error }, 'event listener failed'),
  });
  const controller = await createControllerAdapter(config, { logger, clock });

  const routes = [
    ...controller.routes,
    ...MODULES.map((createRoutes) =>
      createRoutes({ config, logger, clock, db: database.db, events, controller: controller.port }),
    ),
  ];
  const app = buildApp({ logger, routes });
  app.addHook('onClose', () => database.close());
  return app;
}
