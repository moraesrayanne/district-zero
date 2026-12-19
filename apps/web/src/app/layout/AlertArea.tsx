import type { ReactNode } from 'react';

import { ConnectionBanner } from './ConnectionBanner';

// The alert banners of the shell and of the screen. It takes no room while it is empty.
export function AlertArea({ children }: { children?: ReactNode }) {
  return (
    <aside aria-label="Alertas" className="flex flex-col gap-(--dz-gap) empty:hidden">
      <ConnectionBanner />
      {children}
    </aside>
  );
}
