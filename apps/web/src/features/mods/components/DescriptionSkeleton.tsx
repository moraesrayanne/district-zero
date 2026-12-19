import { Skeleton } from '@/shared/ui/primitives/skeleton';

export function DescriptionSkeleton({ label }: { label: string }) {
  return (
    <div role="status" className="flex flex-col gap-2">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-3.5 w-full" />
      <Skeleton className="h-3.5 w-[92%]" />
      <Skeleton className="h-3.5 w-[80%]" />
      <Skeleton className="h-3.5 w-[60%]" />
    </div>
  );
}
