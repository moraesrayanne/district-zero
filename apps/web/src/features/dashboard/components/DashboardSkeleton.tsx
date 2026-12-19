import type { ReactNode } from 'react';

import { PageHeader } from '@/app/layout/PageHeader';
import { useIsMobile } from '@/shared/hooks/useIsMobile';
import { Skeleton } from '@/shared/ui/primitives/skeleton';

import { MetricsGrid } from './MetricsGrid';
import { PAGE_TITLE } from './page-title';

function Frame({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={`rounded-lg border border-border bg-surface-2 p-(--dz-card-padding) ${className ?? ''}`}
    >
      {children}
    </div>
  );
}

// The Painel before the first answer: the same frames, with lines where the text will be.
export function DashboardSkeleton() {
  const isMobile = useIsMobile();

  return (
    <>
      <PageHeader title={PAGE_TITLE} />
      <p role="status" className="sr-only">
        Carregando o Painel
      </p>
      <div className="grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)] gap-(--dz-gap) max-md:grid-cols-1">
        <Frame className="flex flex-col gap-3">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-7 w-40 rounded-pill" />
          <Skeleton className="h-11 rounded-[6px]" />
        </Frame>
        <Frame className="flex flex-col gap-3">
          <Skeleton className="h-3 w-28" />
          <Skeleton className="h-4 w-24" />
        </Frame>
        <Frame className="flex flex-col gap-3">
          <Skeleton className="h-3 w-36" />
          <Skeleton className="h-4 w-32" />
        </Frame>
      </div>
      <MetricsGrid layout={isMobile ? 'mobile' : 'desktop'} />
    </>
  );
}
