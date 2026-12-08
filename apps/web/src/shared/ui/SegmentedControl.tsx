import { useRef, type KeyboardEvent } from 'react';

import { cn } from '@/shared/utils/cn';

interface SegmentedItem<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  items: readonly SegmentedItem<T>[];
  value: T;
  onChange: (value: T) => void;
  // What the group is for ("Métrica", "Período"): read before the options.
  label: string;
  // "tabs" picks which content a panel shows (and moves with the arrow keys); "buttons" picks one
  // option of a setting, like the period of a chart.
  semantics?: 'tabs' | 'buttons';
  // The id of the panel the tabs control.
  panelId?: string;
  className?: string;
  // Classes for every item, for a screen whose design sets a bigger one (the Workshop sort).
  itemClassName?: string;
}

function SegmentedControl<T extends string>({
  items,
  value,
  onChange,
  label,
  semantics = 'buttons',
  panelId,
  className,
  itemClassName,
}: SegmentedControlProps<T>) {
  const refs = useRef(new Map<T, HTMLButtonElement>());
  const tabs = semantics === 'tabs';

  // Arrow keys select and focus the neighbor, as in a tab list.
  function handleKeyDown(event: KeyboardEvent, index: number) {
    if (!tabs) return;
    const offset = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    const home = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : undefined;
    const target =
      home ?? (offset === undefined ? undefined : (index + offset + items.length) % items.length);
    const item = target === undefined ? undefined : items[target];
    if (!item) return;
    event.preventDefault();
    onChange(item.value);
    refs.current.get(item.value)?.focus();
  }

  return (
    <div
      role={tabs ? 'tablist' : 'group'}
      aria-label={label}
      data-slot="segmented-control"
      className={cn('flex gap-0.5 rounded-sm border border-border bg-surface-1 p-0.5', className)}
    >
      {items.map((item, index) => {
        const selected = item.value === value;
        return (
          <button
            key={item.value}
            ref={(node) => {
              if (node) refs.current.set(item.value, node);
              else refs.current.delete(item.value);
            }}
            type="button"
            role={tabs ? 'tab' : undefined}
            aria-selected={tabs ? selected : undefined}
            aria-pressed={tabs ? undefined : selected}
            aria-controls={tabs ? panelId : undefined}
            tabIndex={tabs && !selected ? -1 : undefined}
            onClick={() => {
              onChange(item.value);
            }}
            onKeyDown={(event) => {
              handleKeyDown(event, index);
            }}
            className={cn(
              'cursor-pointer rounded-[5px] px-[9px] py-1 text-xs font-medium',
              selected ? 'bg-border text-text' : 'text-text-muted',
              itemClassName,
            )}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

export { SegmentedControl };
export type { SegmentedControlProps, SegmentedItem };
