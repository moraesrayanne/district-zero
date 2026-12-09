export const changesKeys = {
  all: ['changes'] as const,
  pending: () => [...changesKeys.all, 'pending'] as const,
};
