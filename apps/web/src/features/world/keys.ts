export const worldKeys = {
  all: ['world'] as const,
  options: () => [...worldKeys.all, 'options'] as const,
};
