export const playerHistoryKeys = {
  all: ['players-history'] as const,
  list: (days: number) => [...playerHistoryKeys.all, 'list', days] as const,
};
