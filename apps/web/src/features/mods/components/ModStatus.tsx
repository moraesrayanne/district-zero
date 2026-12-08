import { DownloadIcon, OkMarkIcon, TriangleMarkIcon } from '@/shared/ui/icons';
import { cn } from '@/shared/utils/cn';

import type { ModLoadStatus } from '../types';

const STATUSES: Record<ModLoadStatus, { label: string; tone: string }> = {
  pending: { label: 'Será baixado ao ligar', tone: 'text-text-soft' },
  loaded: { label: 'Carregou', tone: 'text-state-on-fg' },
  failed: { label: 'Não carregou', tone: 'text-state-fault-fg' },
};

// Icon and text together: the color is never the only sign.
export function ModStatus({ status }: { status: ModLoadStatus }) {
  const { label, tone } = STATUSES[status];

  return (
    <span className={cn('inline-flex items-center gap-[7px] text-[13px] font-medium', tone)}>
      {status === 'loaded' && <OkMarkIcon />}
      {status === 'pending' && <DownloadIcon className="text-text-muted" />}
      {status === 'failed' && <TriangleMarkIcon />}
      {label}
    </span>
  );
}
