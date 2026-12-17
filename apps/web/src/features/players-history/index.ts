import { lazy } from 'react';

export const PlayerHistoryPage = lazy(() =>
  import('./components/PlayerHistoryPage').then((module) => ({
    default: module.PlayerHistoryPage,
  })),
);
