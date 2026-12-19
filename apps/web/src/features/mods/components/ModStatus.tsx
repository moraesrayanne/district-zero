import type { ModStatus as Status } from '@dz/shared';

import {
  ClockIcon,
  DownloadIcon,
  OkMarkIcon,
  StepTodoIcon,
  TriangleMarkIcon,
} from '@/shared/ui/icons';
import { cn } from '@/shared/utils/cn';

const STATUSES: Record<Status, { label: string; tone: string }> = {
  pending_download: { label: 'Será baixado ao ligar', tone: 'text-text-soft' },
  loaded: { label: 'Carregado', tone: 'text-state-on-fg' },
  not_loaded: { label: 'Não carregou', tone: 'text-state-fault-fg' },
  unchecked: { label: 'Não conferido', tone: 'text-text-muted' },
};

const PENDING_LABELS = { install: 'Instalação pendente', remove: 'Remoção pendente' } as const;

function StatusIcon({ status }: { status: Status }) {
  if (status === 'loaded') return <OkMarkIcon />;
  if (status === 'not_loaded') return <TriangleMarkIcon />;
  if (status === 'pending_download') return <DownloadIcon className="text-text-muted" />;
  return <StepTodoIcon size={12} />;
}

interface ModStatusProps {
  status: Status;
  // A change of this mod waits for the server to stop or restart.
  pending?: 'install' | 'remove' | null;
  // The Steam has a newer version than the installed one; only `true` shows anything.
  updateAvailable?: boolean | null;
}

// Icon and text together: the color is never the only sign.
export function ModStatus({ status, pending = null, updateAvailable = null }: ModStatusProps) {
  const { label, tone } = STATUSES[status];

  return (
    <span className="flex flex-col items-start gap-1">
      <span className={cn('inline-flex items-center gap-[7px] text-[13px] font-medium', tone)}>
        <StatusIcon status={status} />
        {label}
      </span>
      {updateAvailable === true && (
        <span className="inline-flex items-start gap-[7px] text-xs font-medium text-text-soft">
          <DownloadIcon size={12} className="mt-0.5 flex-none text-text-muted" />
          Atualização disponível, será baixada ao ligar
        </span>
      )}
      {pending && (
        <span className="inline-flex items-center gap-[7px] text-xs font-medium text-pending-text">
          <ClockIcon size={12} />
          {PENDING_LABELS[pending]}
        </span>
      )}
    </span>
  );
}
