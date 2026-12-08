// The shape of what the Backups screen shows. It lives here until the backups API (E12) exists;
// then it moves to @dz/shared as a Zod schema and the sample repository keeps returning it.

export type BackupStatus = 'done' | 'running' | 'failed';

export interface Backup {
  id: string;
  // "Hoje, 03:00", "03 dez, 03:00": the server writes it, in the viewer's time zone.
  date: string;
  // "2,3 GB"; empty while the backup runs or when it failed.
  size?: string;
  origin: 'Automático' | 'Manual';
  status: BackupStatus;
  // Why it failed ("disco cheio"), for the status column.
  reason?: string;
}

export interface BackupsOverview {
  // "Automático todo dia às 03:00 · guarda os últimos 7"
  schedule: string;
  // "Disco: 41 de 80 GB · backups usam 14,6 GB"
  disk: string;
  backups: Backup[];
  // The sentence of the failure of today, in full, when there is one.
  failureNotice?: string;
}
