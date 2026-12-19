export const changesKeys = {
  all: ['changes'] as const,
  pending: () => [...changesKeys.all, 'pending'] as const,
  undo: () => [...changesKeys.all, 'undo'] as const,
};
