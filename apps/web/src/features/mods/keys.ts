import type { WorkshopQuery } from './types';

export const modsKeys = {
  all: ['mods'] as const,
  workshop: (query: WorkshopQuery) => [...modsKeys.all, 'workshop', query] as const,
  overview: () => [...modsKeys.all, 'overview'] as const,
};
