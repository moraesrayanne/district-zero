import { lazy } from 'react';

export const LogPage = lazy(() =>
  import('./components/LogPage').then((module) => ({ default: module.LogPage })),
);
