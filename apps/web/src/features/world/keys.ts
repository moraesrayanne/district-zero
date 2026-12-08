export const worldKeys = {
  all: ['world'] as const,
  catalog: () => [...worldKeys.all, 'catalog'] as const,
};
