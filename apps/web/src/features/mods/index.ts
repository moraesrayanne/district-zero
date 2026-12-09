import { lazy, type ComponentType } from 'react';

import type { ModsPageProps } from './components/ModsPage';

export type { ModsTab } from './components/ModsPage';
export { applyModsStatus, invalidateInstalledMods } from './live';

// The condition stays inline, so the build (which pins the switch to a literal, see
// vite.config.ts) drops the import while the screen is outside the first version. It opens with
// the Workshop tab (#98): until then the Workshop side is a stand-in.
export const ModsPage: ComponentType<ModsPageProps> =
  import.meta.env.VITE_SAMPLE_SCREENS === 'true'
    ? lazy(() => import('./components/ModsPage').then((module) => ({ default: module.ModsPage })))
    : () => null;
