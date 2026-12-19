import type { ComponentProps, ReactNode } from 'react';

import { cn } from '@/shared/utils/cn';

type EmptyStateProps = Omit<ComponentProps<'div'>, 'title'> & {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  // A small technical line under the actions ("Ultima tentativa as 20:39").
  footnote?: ReactNode;
  headingAs?: 'h2' | 'h3' | 'h4';
};

function EmptyState({
  icon,
  title,
  description,
  actions,
  footnote,
  headingAs: Heading = 'h2',
  className,
  ...props
}: EmptyStateProps) {
  return (
    <div
      data-slot="empty-state"
      className={cn(
        'flex flex-col items-start gap-2.5 rounded-lg border border-dashed border-border-strong p-10',
        className,
      )}
      {...props}
    >
      {icon && (
        <span
          aria-hidden
          className="grid size-11 place-items-center rounded-lg border border-border-strong bg-surface-2 text-text-soft [&_svg]:size-5"
        >
          {icon}
        </span>
      )}
      <Heading className="text-[17px] font-semibold">{title}</Heading>
      {description && (
        <p className="max-w-[560px] text-sm leading-[1.55] text-text-muted">{description}</p>
      )}
      {actions && <div className="mt-1 flex flex-wrap gap-2">{actions}</div>}
      {footnote && <p className="font-mono text-xs text-text-muted">{footnote}</p>}
    </div>
  );
}

export { EmptyState };
export type { EmptyStateProps };
