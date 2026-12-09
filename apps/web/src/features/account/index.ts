import { lazy } from 'react';

export const AccountPage = lazy(() =>
  import('./components/AccountPage').then((module) => ({ default: module.AccountPage })),
);
