import { OkMarkIcon, TriangleMarkIcon } from '@/shared/ui/icons';

import type { Backup } from '../types';

// The "Situação" cell: the mark and the words go together, so the color is never the only sign.
export function BackupStatusMark({ backup }: { backup: Backup }) {
  if (backup.status === 'running') {
    return (
      <span className="inline-flex items-center gap-[7px] text-[13px] font-medium text-text-soft">
        <span
          aria-hidden
          className="size-[11px] animate-dz-spin rounded-full border-2 border-text-soft border-r-transparent motion-reduce:animate-none"
        />
        Em andamento
      </span>
    );
  }

  if (backup.status === 'failed') {
    return (
      <span className="inline-flex items-center gap-[7px] text-[13px] font-medium text-state-fault-fg">
        <TriangleMarkIcon />
        Falhou · {backup.reason}
      </span>
    );
  }

  if (backup.status === 'removed') {
    return <span className="text-[13px] text-text-muted">Removido pela retenção</span>;
  }

  return (
    <span className="inline-flex items-center gap-[7px] text-[13px] font-medium text-state-on-fg">
      <OkMarkIcon />
      Concluído
    </span>
  );
}
