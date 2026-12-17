import { accountHandlers } from './account';
import { alertsHandlers } from './alerts';
import { authHandlers } from './auth';
import { autoShutdownHandlers } from './auto-shutdown';
import { backupsHandlers } from './backups';
import { changesHandlers } from './changes';
import { eventsHandlers, serverLogHandlers } from './events';
import { activityHandlers } from './activity';
import { healthHandlers } from './health';
import { metricsHandlers } from './metrics';
import { modsHandlers } from './mods';
import { playersHistoryHandlers } from './players-history';
import { serverHandlers } from './server';
import { worldHandlers } from './world';

// The happy path of each resource. Errors and delays are always set by the test with server.use().
// Each epic adds the handlers of its own endpoints here.
export const defaultHandlers = [
  ...authHandlers,
  ...accountHandlers,
  ...healthHandlers,
  ...serverHandlers,
  ...metricsHandlers,
  ...playersHistoryHandlers,
  ...activityHandlers,
  ...changesHandlers,
  ...alertsHandlers,
  ...autoShutdownHandlers,
  ...backupsHandlers,
  ...modsHandlers,
  ...worldHandlers,
  ...eventsHandlers,
  ...serverLogHandlers,
];
