import type { BackupRun, BackupsResponse } from '@dz/shared';

import { formatBytes } from '@/shared/utils/number';

import { formatRunDate, isToday } from './format';
import { REASON_TEXT } from './reasons';
import type { Backup, BackupsView } from './types';

function backupOf(run: BackupRun, serverNow: string): Backup {
  const base = {
    id: run.startedAt,
    date: formatRunDate(run.startedAt, serverNow),
    origin: run.origin === 'manual' ? ('Manual' as const) : ('Automático' as const),
  };
  if (run.status === 'running') return { ...base, status: 'running' };
  if (run.status === 'success') {
    // The snapshot is gone: no size, and nothing that says the backup still exists.
    if (run.removed) return { ...base, status: 'removed' };
    return {
      ...base,
      status: 'done',
      ...(run.sizeBytes === null ? {} : { size: formatBytes(run.sizeBytes) }),
    };
  }
  return { ...base, status: 'failed', reason: REASON_TEXT[run.reason ?? 'unknown'] };
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

// The failure that tops the screen: the newest run, when it failed or never started. An older
// failure is not repeated here (the table still marks it).
function failureOf(runs: BackupRun[], serverNow: string): BackupsView['failure'] {
  const newest = runs[0];
  if (newest?.status !== 'failure' && newest?.status !== 'missed') return undefined;
  const reason = REASON_TEXT[newest.reason ?? 'unknown'];
  return {
    title: isToday(newest.startedAt, serverNow)
      ? 'O backup de hoje falhou'
      : 'O último backup falhou',
    description: `${formatRunDate(newest.startedAt, serverNow)} · ${capitalize(reason)}.`,
  };
}

export function viewOf({
  runs,
  serverNow,
  historyAvailable,
  request,
  nextRequestAt,
}: BackupsResponse): BackupsView {
  return {
    backups: runs.map((run) => backupOf(run, serverNow)),
    failure: failureOf(runs, serverNow),
    historyAvailable,
    running: runs.some((run) => run.status === 'running'),
    requestPending: request !== null,
    nextRequestAt,
  };
}
