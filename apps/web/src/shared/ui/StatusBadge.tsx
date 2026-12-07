import type { StateTone } from '@dz/shared';
import { CircleCheckIcon, CircleXIcon, LoaderCircleIcon, PowerOffIcon } from 'lucide-react';
import type { ComponentProps, ReactElement } from 'react';

import { cn } from '@/shared/utils/cn';

const TONE_STYLES: Record<StateTone, { icon: ReactElement; className: string }> = {
  on: { icon: <CircleCheckIcon aria-hidden />, className: 'border-state-on text-state-on' },
  off: { icon: <PowerOffIcon aria-hidden />, className: 'border-state-off text-state-off' },
  busy: {
    icon: <LoaderCircleIcon aria-hidden className="animate-spin motion-reduce:animate-none" />,
    className: 'border-state-busy text-state-busy',
  },
  failed: { icon: <CircleXIcon aria-hidden />, className: 'border-state-failed text-state-failed' },
};

type StatusBadgeProps = Omit<ComponentProps<'span'>, 'children'> & {
  tone: StateTone;
  label: string;
};

// The label is the meaning; the colored border and the icon only reinforce it.
function StatusBadge({ tone, label, className, ...props }: StatusBadgeProps) {
  const { icon, className: toneClassName } = TONE_STYLES[tone];

  return (
    <span
      data-slot="status-badge"
      data-tone={tone}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border bg-surface-1 px-3 py-1 text-sm font-medium whitespace-nowrap [&_svg]:size-4 [&_svg]:shrink-0',
        toneClassName,
        className,
      )}
      {...props}
    >
      {icon}
      <span className="text-text-1">{label}</span>
    </span>
  );
}

export { StatusBadge };
export type { StatusBadgeProps };
