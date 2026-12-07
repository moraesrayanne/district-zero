import type { ComponentProps, ReactNode } from 'react';

import { cn } from '@/shared/utils/cn';

type EmptyStateProps = Omit<ComponentProps<'div'>, 'title'> & {
  icon: ReactNode;
  title: string;
  action?: ReactNode;
  headingAs?: 'h2' | 'h3' | 'h4';
};

function EmptyState({
  icon,
  title,
  action,
  headingAs: Heading = 'h2',
  className,
  children,
  ...props
}: EmptyStateProps) {
  return (
    <div
      data-slot="empty-state"
      className={cn(
        'flex flex-col items-center gap-3 rounded-lg border border-dashed p-8 text-center',
        className,
      )}
      {...props}
    >
      <span aria-hidden className="text-text-3 [&_svg]:size-10">
        {icon}
      </span>
      <Heading className="text-lg font-semibold text-text-1">{title}</Heading>
      {children && <p className="max-w-prose text-sm text-text-2">{children}</p>}
      {action && <div className="mt-1 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

export { EmptyState };
export type { EmptyStateProps };
