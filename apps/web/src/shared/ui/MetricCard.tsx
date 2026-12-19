import type { ReactNode } from 'react';

import { cn } from '@/shared/utils/cn';

import { sparklinePath } from './metrics';
import { Skeleton } from './primitives/skeleton';

type MetricCardSize = 'md' | 'sm';

type MetricCardProps = {
  className?: string;
  label: string;
  value: string;
  unit?: string;
  // Small text at the top right: "4 núcleos", "65%".
  caption?: string;
  // Percent of the sparkline's height, oldest first.
  sparkline?: number[];
  // The server is off: the card shows "—" and says so instead of drawing a line.
  idle?: boolean;
  // Instead of the line: why there is no number ("Sem atualização"), always with an icon.
  note?: { icon: ReactNode; text: string };
  loading?: boolean;
  // md is the computer card, sm the phone one (no caption, smaller type, never a button).
  size?: MetricCardSize;
  // The card becomes a button that picks the metric the history chart shows.
  selected?: boolean;
  onSelect?: () => void;
};

const SIZES = {
  md: {
    box: 'rounded-lg p-(--dz-card-padding)',
    label: 'text-[12.5px]',
    value: 'mt-1 text-[22px]',
    unit: 'text-sm',
    spark: 'mt-1.5 h-7',
    height: 28,
    idleText: 'mt-[9px] h-[25px] text-[12.5px]',
    idleLabel: 'Servidor desligado',
  },
  sm: {
    box: 'rounded-[14px] px-3.5 py-3',
    label: 'text-[12.5px]',
    value: 'mt-[3px] text-xl',
    unit: 'text-[13px]',
    spark: 'mt-1.5 h-[22px]',
    height: 24,
    idleText: 'mt-1.5 h-[22px] text-xs',
    idleLabel: 'desligado',
  },
} as const;

function Body({
  label,
  value,
  unit,
  caption,
  sparkline,
  idle,
  note,
  loading,
  size = 'md',
}: Pick<
  MetricCardProps,
  'label' | 'value' | 'unit' | 'caption' | 'sparkline' | 'idle' | 'note' | 'loading' | 'size'
>) {
  const s = SIZES[size];

  if (loading) {
    return (
      <>
        <span className="sr-only">{label}, carregando</span>
        <Skeleton className="h-3 w-[60px]" />
        <Skeleton className="mt-2.5 h-[22px] w-[90px] rounded-[5px]" />
        <Skeleton className="mt-3 h-[22px] rounded-[5px]" />
      </>
    );
  }

  return (
    <>
      <div className={cn('flex justify-between font-medium text-text-muted', s.label)}>
        {label}
        {caption && <span className="font-mono text-[11.5px] font-normal">{caption}</span>}
      </div>
      <div className={cn('font-semibold tracking-[-0.02em] tabular-nums', s.value)}>
        {value}
        {unit && <span className={cn('font-semibold text-text-muted', s.unit)}>{unit}</span>}
      </div>
      {note ? (
        <div className={cn('flex items-center gap-1.5 text-text-muted', s.idleText)}>
          {note.icon}
          {note.text}
        </div>
      ) : idle ? (
        <div className={cn('text-text-muted', s.idleText)}>{s.idleLabel}</div>
      ) : (
        sparkline && (
          <svg
            aria-hidden
            viewBox={`0 0 120 ${s.height}`}
            preserveAspectRatio="none"
            className={cn('block w-full', s.spark)}
          >
            <path
              d={sparklinePath(sparkline, s.height)}
              fill="none"
              stroke="var(--dz-text)"
              strokeWidth="1.4"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        )
      )}
    </>
  );
}

// Specs, section 4. Loading and idle are two different states: loading is "we do not know yet",
// idle is "the server is off, so there is nothing to measure".
function MetricCard({
  size = 'md',
  selected = false,
  onSelect,
  className,
  label,
  value,
  unit,
  caption,
  sparkline,
  idle,
  note,
  loading,
}: MetricCardProps) {
  const box = cn(
    'border border-border bg-surface-2 text-left',
    SIZES[size].box,
    selected && 'border-border-hover',
    className,
  );
  const body = (
    <Body
      label={label}
      value={value}
      unit={unit}
      caption={caption}
      sparkline={sparkline}
      idle={idle}
      note={note}
      loading={loading}
      size={size}
    />
  );

  if (onSelect) {
    return (
      <button
        type="button"
        data-slot="metric-card"
        aria-pressed={selected}
        aria-busy={loading || undefined}
        onClick={onSelect}
        className={cn(box, 'cursor-pointer text-text')}
      >
        {body}
      </button>
    );
  }

  return (
    <div data-slot="metric-card" aria-busy={loading || undefined} className={box}>
      {body}
    </div>
  );
}

export { MetricCard };
export type { MetricCardProps, MetricCardSize };
