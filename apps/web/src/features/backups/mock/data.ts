import type { Backup, BackupsOverview } from '../types';

export type BackupsScenario = 'failed' | 'running' | 'empty';

const SCHEDULE = 'Automático todo dia às 03:00 · guarda os últimos 7';
const DISK = 'Disco: 41 de 80 GB · backups usam 14,6 GB';

const DONE: Backup[] = [
  { id: 'b2', date: 'Ontem, 03:00', size: '2,3 GB', origin: 'Automático', status: 'done' },
  { id: 'b3', date: '03 dez, 03:00', size: '2,2 GB', origin: 'Automático', status: 'done' },
  { id: 'b4', date: '02 dez, 03:00', size: '2,2 GB', origin: 'Automático', status: 'done' },
  { id: 'b5', date: '01 dez, 03:00', size: '2,1 GB', origin: 'Automático', status: 'done' },
  { id: 'b6', date: '30 nov, 03:00', size: '2,0 GB', origin: 'Automático', status: 'done' },
  { id: 'b7', date: '29 nov, 03:00', size: '1,9 GB', origin: 'Automático', status: 'done' },
];

// The three states of the design: today's backup failed (B1), is running (B2), or there is
// none yet (B3). Dates, sizes and the disk are made up.
export function sampleOverview(scenario: BackupsScenario): BackupsOverview {
  if (scenario === 'empty') return { schedule: SCHEDULE, disk: DISK, backups: [] };

  if (scenario === 'running') {
    const today: Backup = {
      id: 'b1',
      date: 'Hoje, 03:00',
      origin: 'Automático',
      status: 'running',
    };
    return { schedule: SCHEDULE, disk: DISK, backups: [today, ...DONE] };
  }

  const today: Backup = {
    id: 'b1',
    date: 'Hoje, 03:00',
    origin: 'Automático',
    status: 'failed',
    reason: 'disco cheio',
  };
  return {
    schedule: SCHEDULE,
    disk: DISK,
    backups: [today, ...DONE],
    failureNotice:
      '05 dez, 03:00 · Disco cheio: faltaram 2,1 GB. Libere espaço ou apague backups antigos.',
  };
}
