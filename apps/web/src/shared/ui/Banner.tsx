import type { ComponentProps, ReactNode } from 'react';

import { cn } from '@/shared/utils/cn';

import { InfoCircleIcon, SwapIcon, TriangleAlertIcon } from './icons';

type BannerTone = 'danger' | 'pending' | 'neutral' | 'conflict';

const TONES: Record<
  BannerTone,
  { icon: ReactNode; className: string; title: string; description: string }
> = {
  danger: {
    icon: <TriangleAlertIcon />,
    className:
      'border-danger-border bg-danger-bg shadow-[inset_4px_0_0_var(--dz-danger)] md:py-3.5',
    title: 'text-sm text-danger-title',
    description: 'text-[13px] text-danger-text',
  },
  pending: {
    icon: <InfoCircleIcon />,
    className: 'border-mark-changed bg-mark-changed-bg',
    title: 'text-[13.5px]',
    description: 'text-[12.5px] text-pending-text md:mt-0',
  },
  neutral: {
    icon: <InfoCircleIcon stroke="var(--dz-mark-caution)" />,
    className: 'border-border-hover bg-surface-2',
    title: 'text-[13.5px]',
    description: 'text-[12.5px] text-text-muted md:mt-0',
  },
  conflict: {
    icon: <SwapIcon />,
    className: 'border-mark-changed bg-surface-2',
    title: 'text-[13.5px]',
    description: 'text-[12.5px] text-text-muted md:mt-0',
  },
};

type BannerProps = Omit<ComponentProps<'div'>, 'title' | 'role'> & {
  tone: BannerTone;
  title: string;
  description?: ReactNode;
  // Buttons and links. They sit at the right on a computer and under the text on a phone.
  actions?: ReactNode;
  // Replaces the icon of the tone, for a notice that has a more exact one (no connection, say).
  icon?: ReactNode;
  // Only the danger tone is announced at once; pass false for one that was already there when the
  // page opened, so the screen reader does not interrupt the person.
  announce?: boolean;
};

// Always in the page flow, never floating over the content.
function Banner({
  tone,
  title,
  description,
  actions,
  icon,
  announce = true,
  className,
  children,
  ...props
}: BannerProps) {
  const styles = TONES[tone];

  return (
    <div
      data-slot="banner"
      data-tone={tone}
      role={tone === 'danger' && announce ? 'alert' : 'status'}
      className={cn(
        'grid grid-cols-[auto_1fr] items-start gap-x-3 rounded-lg border px-3.5 py-3 text-text',
        'md:grid-cols-[auto_1fr_auto] md:items-center md:gap-x-3.5 md:rounded-md md:px-4',
        styles.className,
        className,
      )}
      {...props}
    >
      <span className="mt-px flex md:mt-0">{icon ?? styles.icon}</span>
      <div className="min-w-0">
        <p className={cn('font-semibold', styles.title)}>{title}</p>
        {description && <p className={cn('mt-px', styles.description)}>{description}</p>}
        {children}
      </div>
      {actions && (
        <div className="col-start-2 mt-2 flex flex-wrap items-center gap-2 md:col-start-3 md:mt-0">
          {actions}
        </div>
      )}
    </div>
  );
}

export { Banner };
export type { BannerProps, BannerTone };
