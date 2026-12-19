import { statusTone, type ServerStatus, type StateTone } from '@dz/shared';
import { cva } from 'class-variance-authority';
import type { ComponentProps } from 'react';

import { cn } from '@/shared/utils/cn';

import { StatusMark } from './icons';
import { STATUS_LABELS } from './status-labels';

const TONE_CLASSES: Record<StateTone, string> = {
  off: 'border-border-strong text-text-soft',
  updating: 'bg-state-updating/12 text-state-updating-fg',
  transition: 'bg-state-transition/12 text-state-transition-fg',
  on: 'bg-state-on/12 text-state-on-fg',
  fault: 'bg-state-fault/12 text-state-fault-fg',
};

const badgeVariants = cva(
  'inline-flex items-center rounded-pill border border-transparent font-semibold whitespace-nowrap',
  {
    variants: {
      size: {
        sm: 'gap-[7px] py-1 pr-[11px] pl-[9px] text-[13px]',
        md: 'gap-2 py-[5px] pr-3 pl-2.5 text-sm',
        lg: 'gap-2 py-1.5 pr-[13px] pl-[11px] text-base',
      },
    },
    defaultVariants: { size: 'md' },
  },
);

const MARK_SIZES = { sm: 10, md: 11, lg: 12 } as const;

type StatusBadgeProps = Omit<ComponentProps<'span'>, 'children'> & {
  status: ServerStatus;
  // sm is the Design System catalog, md the Painel on a computer, lg the Painel on a phone.
  size?: keyof typeof MARK_SIZES;
};

// The text is the meaning; the shape of the mark and the color only reinforce it.
function StatusBadge({ status, size = 'md', className, ...props }: StatusBadgeProps) {
  return (
    <span
      data-slot="status-badge"
      data-status={status}
      className={cn(
        badgeVariants({ size }),
        TONE_CLASSES[statusTone[status]],
        // "Sem comunicação" is a state of the dashboard, not of the game. The catalog (sm) draws it
        // dashed; the Painel (md, lg) draws it solid.
        status === 'offline' && 'border-border-hover',
        status === 'offline' && size === 'sm' && 'border-dashed',
        className,
      )}
      {...props}
    >
      <StatusMark status={status} size={MARK_SIZES[size]} />
      {STATUS_LABELS[status]}
    </span>
  );
}

export { StatusBadge };
export type { StatusBadgeProps };
