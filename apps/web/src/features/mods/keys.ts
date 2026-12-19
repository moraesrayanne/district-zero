import type { WorkshopSearchQuery } from '@dz/shared';

export const modsKeys = {
  all: ['mods'] as const,
  installed: () => [...modsKeys.all, 'installed'] as const,
  removalCheck: (workshopId: string) => [...modsKeys.all, 'removal-check', workshopId] as const,
  workshop: (query: WorkshopSearchQuery) => [...modsKeys.all, 'workshop', query] as const,
  workshopItem: (workshopId: string) => [...modsKeys.all, 'workshop-item', workshopId] as const,
  installCheck: (workshopId: string) => [...modsKeys.all, 'install-check', workshopId] as const,
  // The Mod IDs that did not load in the last check of a start, until the person dismisses them.
  newlyFailed: () => [...modsKeys.all, 'newly-failed'] as const,
};
