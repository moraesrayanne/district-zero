import { lazy } from 'react';

// The screen is a split chunk of its own: the menu only needs the pending count, and must not pull
// the whole Painel (and its sample data) into the first load of every route.
export const DashboardPage = lazy(() =>
  import('./components/DashboardPage').then((module) => ({ default: module.DashboardPage })),
);
export { usePendingCount } from './hooks/useDashboard';
export { DASHBOARD_MOCK } from './config';
