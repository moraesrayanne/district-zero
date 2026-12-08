import { lazy } from 'react';

// The condition stays inline, so the build (which pins the switch to a literal, see
// vite.config.ts) drops the import, and with it the screen and its sample data, while the screen
// is outside the first version. Once the account API is connected, load the page unconditionally.
export const AccountPage =
  import.meta.env.VITE_SAMPLE_SCREENS === 'true'
    ? lazy(() =>
        import('./components/AccountPage').then((module) => ({ default: module.AccountPage })),
      )
    : () => null;
