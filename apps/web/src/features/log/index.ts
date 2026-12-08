import { lazy } from 'react';

// The condition stays inline, so the build (which pins the switch to a literal, see
// vite.config.ts) drops the import, and with it the screen and its sample data, while the screen
// is outside the first version. Once the log stream is connected, load the page unconditionally.
export const LogPage =
  import.meta.env.VITE_SAMPLE_SCREENS === 'true'
    ? lazy(() => import('./components/LogPage').then((module) => ({ default: module.LogPage })))
    : () => null;
