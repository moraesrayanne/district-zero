// Everything a component test needs to simulate the API: import from '@/test/msw'.
export { http, HttpResponse, delay } from 'msw';

export * from './factories';
export { alertsState } from './handlers/alerts';
export { autoShutdownState } from './handlers/auto-shutdown';
export { accountState, LOCKING_PASSWORD, REUSED_NEW_PASSWORD } from './handlers/account';
export {
  authState,
  BAD_PASSWORD_SUFFIX,
  CODES,
  ENROLLMENT,
  LOCKED_UNTIL,
  TEMPORARY_PASSWORD,
  USERS,
} from './handlers/auth';
export { changesState, undoState } from './handlers/changes';
export { INSTALLED_MODS, modsState, WORKSHOP_ITEMS } from './handlers/mods';
export { spyOnLogout } from './spies';
export { mockServerEvents, type MockServerEvents } from './sse';
export { server } from './server';
