import type { ReactNode } from 'react';

// tabIndex -1 lets the app move focus here after a navigation.
export function PageTitle({ children }: { children: ReactNode }) {
  return (
    <h1 tabIndex={-1} className="text-2xl font-semibold outline-none">
      {children}
    </h1>
  );
}
