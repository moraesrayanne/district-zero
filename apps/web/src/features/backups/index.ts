import { lazy } from 'react';

export { invalidateBackups } from './live';

export const BackupsPage = lazy(() =>
  import('./components/BackupsPage').then((module) => ({ default: module.BackupsPage })),
);
