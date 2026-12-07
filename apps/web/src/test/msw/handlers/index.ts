import { eventsHandlers } from './events';
import { healthHandlers } from './health';

// The happy path of each resource. Errors and delays are always set by the test with server.use().
// Each epic adds the handlers of its own endpoints here.
export const defaultHandlers = [...healthHandlers, ...eventsHandlers];
