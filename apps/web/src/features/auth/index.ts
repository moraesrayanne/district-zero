import { lazy } from 'react';

// The two screens load on their own, so the form library stays out of the first load of the
// Painel: whoever is already signed in never needs it.
export const FirstAccessPage = lazy(() =>
  import('./components/FirstAccessPage').then((module) => ({ default: module.FirstAccessPage })),
);
// The QR code library comes with this one only: neither the Painel nor the login loads it.
export const TotpSetup = lazy(() =>
  import('./components/TotpSetup').then((module) => ({ default: module.TotpSetup })),
);
export const LoginPage = lazy(() =>
  import('./components/LoginPage').then((module) => ({ default: module.LoginPage })),
);
export const TotpPage = lazy(() =>
  import('./components/TotpPage').then((module) => ({ default: module.TotpPage })),
);

export { PasswordConfirmDialog } from './components/PasswordConfirmDialog';
export type { TotpSetupPhase } from './components/TotpSetup';
export { destinationFor } from './destination';
export { useLogout } from './hooks/useLogout';
export {
  useHasActiveSession,
  useIsOperator,
  useRole,
  useSession,
  useSessionUser,
} from './hooks/useSession';
export { ROLE_LABELS } from './role-labels';
export { authKeys } from './keys';
export { createSessionSource, sessionQueryOptions } from './session-query';
