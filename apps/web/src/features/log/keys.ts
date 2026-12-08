export const logKeys = {
  all: ['log'] as const,
  lines: () => [...logKeys.all, 'lines'] as const,
};
