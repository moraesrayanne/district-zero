import { cn } from '@/shared/utils/cn';

// Stands in for the preview image of a mod: its two letters on a striped tile. The stripes are
// the design's own way of saying "image goes here".
const SIZES = {
  row: 'size-10 rounded-[7px] text-[11px] bg-[repeating-linear-gradient(-45deg,var(--dz-surface-3)_0_5px,var(--dz-hatch)_5px_10px)]',
  dialog:
    'h-[54px] w-24 rounded-[8px] text-sm bg-[repeating-linear-gradient(-45deg,var(--dz-surface-3)_0_6px,var(--dz-hatch)_6px_12px)]',
  group:
    'size-[26px] rounded-[6px] text-[9.5px] bg-[repeating-linear-gradient(-45deg,var(--dz-surface-3)_0_4px,var(--dz-hatch)_4px_8px)]',
} as const;

export function ModTile({
  abbr,
  size,
  className,
}: {
  abbr: string;
  size: keyof typeof SIZES;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid flex-none place-items-center font-mono font-semibold text-text-muted',
        SIZES[size],
        className,
      )}
    >
      {abbr}
    </span>
  );
}
