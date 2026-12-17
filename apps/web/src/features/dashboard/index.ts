import { lazy } from 'react';

// The screen is a split chunk of its own: the menu only needs the pending count, and must not pull
// the whole Painel (and its sample data) into the first load of every route.
export const DashboardPage = lazy(() =>
  import('./components/DashboardPage').then((module) => ({ default: module.DashboardPage })),
);
export { usePendingCount } from './hooks/useDashboard';
export { DASHBOARD_MOCK } from './config';
export { applyAutoShutdown } from './auto-shutdown/cache';

// The stream handlers load the code that maps the state when the first event arrives, so the first
// load of every route does not carry it.
const live = () => import('./live');
export const applyServerState: (typeof import('./live'))['applyServerState'] = (state, client) =>
  void live().then((module) => module.applyServerState(state, client));
export const applyServerProgress: (typeof import('./live'))['applyServerProgress'] = (
  progress,
  client,
) => void live().then((module) => module.applyServerProgress(progress, client));
export const applyPlayers: (typeof import('./live'))['applyPlayers'] = (players, client) =>
  void live().then((module) => module.applyPlayers(players, client));
export const applyMetricsSample: (typeof import('./live'))['applyMetricsSample'] = (
  sample,
  client,
) => void live().then((module) => module.applyMetricsSample(sample, client));
