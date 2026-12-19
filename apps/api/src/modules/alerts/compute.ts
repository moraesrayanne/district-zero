import { ALERT_ORDER, type Alert, type Author } from '@dz/shared';
import { windowStartOf, type BackupStatus } from '../backup';
import { type GameUpdate } from './game-update';

export interface PendingSummary {
  count: number;
  authors: readonly Author[];
}

// What the rules need, already read: the calculation never touches a file or the database. A
// source that could not be read is null, and the alerts of it are left out of the list.
export interface AlertInputs {
  backup: BackupStatus | null;
  changes: PendingSummary | null;
  // The server was started outside the dashboard (the same fact the Painel shows).
  externalStart: boolean;
  // The keys of the occurrences marked as seen.
  acks: ReadonlySet<string>;
  // The installed build and the latest one of its branch; null when either is not known.
  gameUpdate: GameUpdate | null;
}

// A backup that left no result file at all has no occurrence to name: one key stands for it.
const NO_RESULT_ID = 'no_result';

function sameAuthor(a: Author, b: Author) {
  return a.kind === 'user' && b.kind === 'user' ? a.id === b.id : a.kind === b.kind;
}

export function uniqueAuthors(authors: readonly Author[]): Author[] {
  return authors.reduce<Author[]>(
    (all, author) => (all.some((known) => sameAuthor(known, author)) ? all : [...all, author]),
    [],
  );
}

function iso(date: Date | null | undefined) {
  return date ? date.toISOString() : null;
}

// When the occurrence happened, from its key: the run, the window that went by or the file.
function occurredAt(status: BackupStatus): string | null {
  const key = status.occurrenceKey;
  if (key === null) return null;
  const [type, ...rest] = key.split(':');
  const value = rest.join(':');
  if (type === 'missed') return iso(windowStartOf(value));
  return iso(status.lastRun?.startedAt ?? (type === 'invalid' ? new Date(value) : null));
}

function backupAlerts(status: BackupStatus, acks: ReadonlySet<string>): Alert[] {
  const alerts: Alert[] = [];
  const failing =
    status.state === 'failed' || status.state === 'missed' || status.state === 'unknown';
  if (failing) {
    const id = status.occurrenceKey ?? NO_RESULT_ID;
    if (!acks.has(id)) {
      alerts.push({
        kind: 'backup.failed',
        id,
        data: {
          at: occurredAt(status),
          reason: status.reason ?? 'no_result',
          lastSuccessAt: iso(status.lastSuccessAt),
        },
      });
    }
  }
  if (status.state === 'running') {
    alerts.push({
      kind: 'backup.running',
      id: 'backup.running',
      data: { since: iso(status.lastRun?.startedAt) },
    });
  }
  return alerts;
}

function changesAlerts(changes: PendingSummary, externalStart: boolean): Alert[] {
  if (changes.count === 0) return [];
  // Started outside the dashboard, the changes are not in effect: that is the alert, and the list
  // of the changes is shown with it. Otherwise they only wait for the next cycle.
  if (externalStart) {
    return [{ kind: 'changes.unapplied', id: 'changes.unapplied', data: { count: changes.count } }];
  }
  return [
    {
      kind: 'changes.pending',
      id: 'changes.pending',
      data: { count: changes.count, authors: uniqueAuthors(changes.authors) },
    },
  ];
}

// Different, and not "greater": a branch can go back to an earlier version, and SteamCMD downloads
// it too (ADR-0014).
function gameAlerts(update: GameUpdate): Alert[] {
  if (update.installedBuildId === update.latestBuildId) return [];
  return [{ kind: 'game.update_available', id: 'game.update_available', data: update }];
}

// The alerts that are on, most severe first, and in a fixed order inside a level (PRD 6.2.4).
export function computeAlerts({
  backup,
  changes,
  externalStart,
  acks,
  gameUpdate,
}: AlertInputs): Alert[] {
  const alerts = [
    ...(backup ? backupAlerts(backup, acks) : []),
    ...(changes ? changesAlerts(changes, externalStart) : []),
    ...(gameUpdate ? gameAlerts(gameUpdate) : []),
  ];
  return alerts.sort((a, b) => ALERT_ORDER.indexOf(a.kind) - ALERT_ORDER.indexOf(b.kind));
}
