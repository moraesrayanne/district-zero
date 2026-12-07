import type { ReactNode } from 'react';

// Login and first access: no menu, nothing but the form.
export function BareLayout({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-card p-page">
      {children}
    </main>
  );
}
