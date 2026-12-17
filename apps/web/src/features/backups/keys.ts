export const backupsKeys = {
  all: ['backups'] as const,
  runs: () => [...backupsKeys.all, 'runs'] as const,
  server: () => [...backupsKeys.all, 'server'] as const,
  disk: () => [...backupsKeys.all, 'disk'] as const,
};
