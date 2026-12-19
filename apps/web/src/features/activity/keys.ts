export const activityKeys = {
  all: ['activity'] as const,
  timeline: () => [...activityKeys.all, 'timeline'] as const,
  // The newest action alone, for the shortcut of the Painel.
  latest: () => [...activityKeys.all, 'latest'] as const,
};
