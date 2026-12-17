import { lazy } from 'react';

export { activityKeys } from './keys';
export { invalidateActivity } from './live';
export { useLatestActivity } from './hooks/useActivityTimeline';
export { summarizeActivity } from './utils/summary';
export { describeActivity } from './utils/describe';
export { groupByDay } from './utils/days';

export const ActivityPage = lazy(() =>
  import('./components/ActivityPage').then((module) => ({ default: module.ActivityPage })),
);
