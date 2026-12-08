import type { Backup } from '../types';

import { BackupStatusMark } from './BackupStatusMark';

const COLUMNS =
  'grid grid-cols-[minmax(0,1.3fr)_120px_minmax(0,1fr)_minmax(0,1.2fr)] gap-4 px-[18px]';

// The list of backups (DZ Backups): date, size, origin and situation, newest first.
export function BackupsTable({ backups }: { backups: Backup[] }) {
  return (
    <div
      role="table"
      aria-label="Backups"
      className="overflow-hidden rounded-lg border border-border bg-surface-2"
    >
      <div
        role="row"
        className={`${COLUMNS} border-b border-border py-2.5 text-xs font-medium text-text-muted`}
      >
        <span role="columnheader">Data</span>
        <span role="columnheader">Tamanho</span>
        <span role="columnheader">Origem</span>
        <span role="columnheader">Situação</span>
      </div>
      {backups.map((backup) => (
        <div
          key={backup.id}
          role="row"
          className={`${COLUMNS} items-center border-b border-divider py-[13px] text-sm`}
        >
          <span role="cell" className="font-medium">
            {backup.date}
          </span>
          <span role="cell" className="font-mono text-[13px] text-text-soft">
            {backup.size ?? '—'}
          </span>
          <span role="cell" className="text-text-soft">
            {backup.origin}
          </span>
          <span role="cell">
            <BackupStatusMark backup={backup} />
          </span>
        </div>
      ))}
    </div>
  );
}
