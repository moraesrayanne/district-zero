import type { ComponentProps, ReactNode } from 'react';

import { cn } from '@/shared/utils/cn';

type PageTitleProps = Omit<ComponentProps<'h1'>, 'children'> & { children: ReactNode };

// tabIndex -1 lets the app move focus here after a navigation.
export function PageTitle({ className, children, ...props }: PageTitleProps) {
  return (
    <h1
      tabIndex={-1}
      className={cn('text-[22px] font-semibold tracking-[-0.02em] outline-none', className)}
      {...props}
    >
      {children}
    </h1>
  );
}
