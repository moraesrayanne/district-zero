import { SegmentedControl } from '@/shared/ui/SegmentedControl';
import { cn } from '@/shared/utils/cn';

import type { ActivityAuthorOption, ActivityFilter, ActivityKind } from '../types';

import { CalendarIcon, SmallChevronIcon } from './icons';

const KINDS: { value: ActivityKind; label: string }[] = [
  { value: 'power', label: 'Energia' },
  { value: 'mod', label: 'Mods' },
  { value: 'world', label: 'Mundo' },
  { value: 'backup', label: 'Backups' },
];

interface ActivityFiltersProps {
  filter: ActivityFilter;
  authors: ActivityAuthorOption[];
  onChange: (filter: ActivityFilter) => void;
}

// The author is one choice, the kinds can be several: none picked shows every kind.
export function ActivityFilters({ filter, authors, onChange }: ActivityFiltersProps) {
  const toggle = (kind: ActivityKind) => {
    const kinds = filter.kinds.includes(kind)
      ? filter.kinds.filter((candidate) => candidate !== kind)
      : [...filter.kinds, kind];
    onChange({ ...filter, kinds });
  };

  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <SegmentedControl
        label="Autor"
        items={authors.map(({ value, label }) => ({ value, label }))}
        value={filter.author}
        onChange={(author) => {
          onChange({ ...filter, author });
        }}
        className="rounded-sm"
        itemClassName="px-[11px] py-1.5 text-[12.5px]"
      />
      <div role="group" aria-label="Tipo" className="flex gap-1.5">
        {KINDS.map(({ value, label }) => {
          const on = filter.kinds.includes(value);
          return (
            <button
              key={value}
              type="button"
              aria-pressed={on}
              onClick={() => {
                toggle(value);
              }}
              className={cn(
                'flex cursor-pointer items-center gap-1.5 rounded-pill border px-[11px] py-1.5 text-[12.5px] font-medium',
                on ? 'border-text bg-surface-3 text-text' : 'border-border-strong text-text-soft',
              )}
            >
              {on && <span aria-hidden>✓</span>}
              {label}
            </button>
          );
        })}
      </div>
      {/* The period is fixed for now: the design shows it as a label, with no menu behind it. */}
      <span className="ml-auto flex items-center gap-2 rounded-sm border border-border-strong bg-surface-1 px-[11px] py-[7px] text-[12.5px] font-medium">
        <CalendarIcon className="text-text-muted" />
        Últimos 7 dias
        <SmallChevronIcon className="text-text-muted" />
      </span>
    </div>
  );
}
