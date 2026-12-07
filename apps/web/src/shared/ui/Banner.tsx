import { InfoIcon, OctagonXIcon, TriangleAlertIcon, XIcon } from 'lucide-react';
import type { ComponentProps, ReactElement, ReactNode } from 'react';

import { cn } from '@/shared/utils/cn';

import type { BannerSeverity } from './banner-severity';
import { Button } from './primitives/button';

const SEVERITY_STYLES: Record<
  BannerSeverity,
  { icon: ReactElement; spokenLabel: string; className: string; iconClassName: string }
> = {
  info: {
    icon: <InfoIcon aria-hidden />,
    spokenLabel: 'Informação',
    className: 'border-accent-solid',
    iconClassName: 'text-accent-solid',
  },
  warning: {
    icon: <TriangleAlertIcon aria-hidden />,
    spokenLabel: 'Aviso',
    className: 'border-state-busy',
    iconClassName: 'text-state-busy',
  },
  error: {
    icon: <OctagonXIcon aria-hidden />,
    spokenLabel: 'Erro',
    className: 'border-state-failed',
    iconClassName: 'text-state-failed',
  },
};

type BannerProps = Omit<ComponentProps<'div'>, 'title' | 'role'> & {
  severity: BannerSeverity;
  title: string;
  action?: ReactNode;
  onDismiss?: () => void;
  dismissLabel?: string;
  // An error is announced at once by default; pass false for one that was already there when the
  // page opened, so the screen reader does not interrupt the person.
  announce?: boolean;
};

function Banner({
  severity,
  title,
  action,
  onDismiss,
  dismissLabel = 'Dispensar aviso',
  announce = true,
  className,
  children,
  ...props
}: BannerProps) {
  const {
    icon,
    spokenLabel,
    className: severityClassName,
    iconClassName,
  } = SEVERITY_STYLES[severity];

  return (
    <div
      data-slot="banner"
      data-severity={severity}
      role={severity === 'error' && announce ? 'alert' : 'status'}
      className={cn(
        'flex items-start gap-3 rounded-lg border border-l-4 bg-surface-2 p-card text-text-1',
        severityClassName,
        className,
      )}
      {...props}
    >
      <span className={cn('mt-0.5 shrink-0 [&_svg]:size-5', iconClassName)}>{icon}</span>
      <div className="grid min-w-0 flex-1 gap-1">
        <p className="font-semibold">
          <span className="sr-only">{spokenLabel}: </span>
          {title}
        </p>
        {children && <div className="text-sm text-text-2">{children}</div>}
        {action && <div className="mt-1 flex flex-wrap items-center gap-2">{action}</div>}
      </div>
      {onDismiss && (
        <Button variant="ghost" size="icon" aria-label={dismissLabel} onClick={onDismiss}>
          <XIcon aria-hidden />
        </Button>
      )}
    </div>
  );
}

export { Banner };
export type { BannerProps, BannerSeverity };
