import { lazy } from 'react';

export { invalidateWorld } from './live';
export { useWorldSummary } from './hooks/useWorldSummary';

// The screen loads on its own, so the 330 options and their controls stay out of the first load.
export const WorldPage = lazy(() =>
  import('./components/WorldPage').then((module) => ({ default: module.WorldPage })),
);
