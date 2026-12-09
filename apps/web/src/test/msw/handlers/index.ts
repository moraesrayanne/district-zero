import { accountHandlers } from './account';
import { authHandlers } from './auth';
import { changesHandlers } from './changes';
import { eventsHandlers } from './events';
import { activityHandlers } from './activity';
import { healthHandlers } from './health';
import { metricsHandlers } from './metrics';
import { modsHandlers } from './mods';
import { serverHandlers } from './server';

// The happy path of each resource. Errors and delays are always set by the test with server.use().
// Each epic adds the handlers of its own endpoints here.
export const defaultHandlers = [
  ...authHandlers,
  ...accountHandlers,
  ...healthHandlers,
  ...serverHandlers,
  ...metricsHandlers,
  ...activityHandlers,
  ...changesHandlers,
  ...modsHandlers,
  ...eventsHandlers,
];
