import { useMatches } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { PageTitle } from '@/shared/ui/PageTitle';

// Stand-in until the feature epic of each route fills it in.
export function PlaceholderScreen({ children }: { children: ReactNode }) {
  const title = useMatches({ select: (matches) => matches.at(-1)?.staticData.title });

  return (
    <>
      <PageTitle>{title}</PageTitle>
      <p className="text-text-2">{children}</p>
    </>
  );
}
