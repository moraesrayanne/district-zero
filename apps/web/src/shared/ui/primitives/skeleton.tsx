import type { ComponentProps } from 'react';

import { cn } from '@/shared/utils/cn';

// Decorative: the screen that uses it announces the loading state in text.
function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      aria-hidden
      data-slot="skeleton"
      className={cn('animate-pulse rounded-md bg-surface-3 motion-reduce:animate-none', className)}
      {...props}
    />
  );
}

export { Skeleton };
