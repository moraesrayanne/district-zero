// What the Backups screen shows, already in words: the API sends instants and codes
// (@dz/shared), `view.ts` turns them into this.

export type BackupStatus = 'done' | 'running' | 'failed' | 'removed';

export interface Backup {
  // The `startedAt` of the run: it never repeats.
  id: string;
  // "Hoje, 03:00", "Ontem, 03:00", "03 dez, 03:00": always in the time of Brasilia.
  date: string;
  // "2,3 GB"; absent while the backup runs, when it failed or when the retention took it away.
  size?: string;
  origin: 'Automático' | 'Manual';
  status: BackupStatus;
  // Why it failed, in lower case, to follow "Falhou · ".
  reason?: string;
}

export interface BackupsView {
  backups: Backup[];
  // The sentence under the banner of the failure, when the newest run failed.
  failure?: { title: string; description: string };
  // false while the script does not write the history yet.
  historyAvailable: boolean;
  // Some run is going on: the screen reads the list again by itself.
  running: boolean;
  // A request that the server did not start yet.
  requestPending: boolean;
  // When the minimum interval between two requests ends (ISO); null when it already ended.
  nextRequestAt: string | null;
}
