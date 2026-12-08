import { useMatches } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { PageHeader } from './PageHeader';

// Stand-in until the feature epic of each route fills it in.
export function PlaceholderScreen({ children }: { children: ReactNode }) {
  const title = useMatches({ select: (matches) => matches.at(-1)?.staticData.title });

  return (
    <>
      <PageHeader title={title} />
      <p className="text-sm text-text-muted">{children}</p>
    </>
  );
}
