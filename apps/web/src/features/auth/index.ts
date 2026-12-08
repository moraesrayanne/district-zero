import { lazy } from 'react';

// The two screens load on their own, so the form library stays out of the first load of the
// Painel: whoever is already signed in never needs it.
export const LoginPage = lazy(() =>
  import('./components/LoginPage').then((module) => ({ default: module.LoginPage })),
);
export const TotpPage = lazy(() =>
  import('./components/TotpPage').then((module) => ({ default: module.TotpPage })),
);

export { destinationFor } from './destination';
export { useLogout } from './hooks/useLogout';
export { useHasActiveSession, useSession, useSessionUser } from './hooks/useSession';
export { authKeys } from './keys';
export { createSessionSource, sessionQueryOptions } from './session-query';
