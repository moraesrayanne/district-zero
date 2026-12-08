import type { ReactNode } from 'react';

import { cn } from '@/shared/utils/cn';

// The card every block of the Conta screen sits in: a title with its line of help, and the body.
export function AccountCard({
  id,
  title,
  description,
  aside,
  asideAlign = 'center',
  children,
  className,
}: {
  id: string;
  title: string;
  description: string;
  // What sits at the right of the title: the state of the 2FA, the button that ends the sessions.
  aside?: ReactNode;
  // The badge of the 2FA sits at the top, level with the title; a button sits at the middle.
  asideAlign?: 'start' | 'center';
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-labelledby={id}
      className={cn('rounded-lg border border-border bg-surface-2', className)}
    >
      <div
        className={cn(
          'flex gap-3.5 border-b border-border px-[18px] py-4',
          asideAlign === 'start' ? 'items-start' : 'items-center',
        )}
      >
        <div className="flex-1">
          <h2 id={id} className="text-[15px] font-semibold">
            {title}
          </h2>
          <p className="mt-0.5 text-[13px] text-text-muted">{description}</p>
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}
