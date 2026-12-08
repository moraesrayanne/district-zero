import type { ReactNode } from 'react';

import { PageTitle } from '@/shared/ui/PageTitle';

import { AlertArea } from './AlertArea';

interface PageHeaderProps {
  title: ReactNode;
  // At the right of the title on a computer: the power buttons of the Painel, for instance.
  actions?: ReactNode;
  // Banners the screen adds to the alert area, after the ones of the shell.
  alerts?: ReactNode;
}

// The title row of a screen, followed by the alerts: the order of DZ Painel. The phone shows no
// title (its header has the name of the app), but the heading stays for screen readers.
export function PageHeader({ title, actions, alerts }: PageHeaderProps) {
  return (
    <>
      <div className="flex items-center gap-3.5">
        <PageTitle className="max-md:sr-only">{title}</PageTitle>
        {actions && <div className="ml-auto flex flex-col items-end gap-1.5">{actions}</div>}
      </div>
      <AlertArea>{alerts}</AlertArea>
    </>
  );
}
