import type { ReactNode } from 'react';

import { PageTitle } from '@/shared/ui/PageTitle';
import { cn } from '@/shared/utils/cn';

import { AlertArea } from './AlertArea';

interface PageHeaderProps {
  title: ReactNode;
  // The small line above the title ("Steam Workshop" over Mods).
  eyebrow?: ReactNode;
  // At the right of the title on a computer: the power buttons of the Painel, for instance.
  actions?: ReactNode;
  // Banners the screen adds to the alert area, after the ones of the shell.
  alerts?: ReactNode;
}

// The title row of a screen, followed by the alerts: the order of DZ Painel. The phone shows no
// title (its header has the name of the app), but the heading stays for screen readers.
export function PageHeader({ title, eyebrow, actions, alerts }: PageHeaderProps) {
  return (
    <>
      <div className={cn('flex gap-3.5', eyebrow ? 'items-end' : 'items-center')}>
        {eyebrow ? (
          <div>
            <p className="text-[13px] text-text-muted max-md:sr-only">{eyebrow}</p>
            <PageTitle className="mt-0.5 max-md:sr-only">{title}</PageTitle>
          </div>
        ) : (
          <PageTitle className="max-md:sr-only">{title}</PageTitle>
        )}
        {actions && <div className="ml-auto flex flex-col items-end gap-1.5">{actions}</div>}
      </div>
      <AlertArea>{alerts}</AlertArea>
    </>
  );
}
