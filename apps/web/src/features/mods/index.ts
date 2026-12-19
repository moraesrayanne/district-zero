import { lazy } from 'react';

export { applyModsStatus, invalidateInstalledMods } from './live';
export { useInstalledMods } from './hooks/useInstalledMods';
export { parseModsSearch, type ModsSearch } from './utils/search';

// The screen loads on its own, so the form library and the dialogs stay out of the first load of
// the Painel.
export const ModsPage = lazy(() =>
  import('./components/ModsPage').then((module) => ({ default: module.ModsPage })),
);
