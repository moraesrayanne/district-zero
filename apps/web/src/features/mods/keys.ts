export const modsKeys = {
  all: ['mods'] as const,
  installed: () => [...modsKeys.all, 'installed'] as const,
  removalCheck: (workshopId: string) => [...modsKeys.all, 'removal-check', workshopId] as const,
  // The Mod IDs that did not load in the last check of a start, until the person dismisses them.
  newlyFailed: () => [...modsKeys.all, 'newly-failed'] as const,
};
