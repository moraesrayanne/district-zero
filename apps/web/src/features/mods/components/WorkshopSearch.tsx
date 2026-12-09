import { WORKSHOP_SORTS, type WorkshopSearchQuery, type WorkshopSort } from '@dz/shared';
import { useEffect, useState, type KeyboardEvent } from 'react';

import { SearchField } from '@/shared/ui/SearchField';
import { SegmentedControl, type SegmentedItem } from '@/shared/ui/SegmentedControl';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/primitives/select';

import { PER_PAGE_OPTIONS } from '../utils/search';

// How long after the last key the search runs; Enter runs it at once.
export const SEARCH_DELAY_MS = 400;

const SORT_LABELS: Record<WorkshopSort, string> = {
  relevance: 'Relevância',
  popular: 'Em alta',
  subscriptions: 'Mais inscritos',
  recent: 'Mais recentes',
  updated: 'Atualizados',
};

const SORTS: readonly SegmentedItem<WorkshopSort>[] = WORKSHOP_SORTS.map((value) => ({
  value,
  label: SORT_LABELS[value],
}));

interface WorkshopSearchProps {
  query: WorkshopSearchQuery;
  onChange: (patch: Partial<WorkshopSearchQuery>) => void;
}

// The text, the order and the size of the page. The text is the person's until they stop typing:
// only then it goes to the address (and the list is read again).
export function WorkshopSearch({ query, onChange }: WorkshopSearchProps) {
  const [text, setText] = useState(query.q);
  const [shownQ, setShownQ] = useState(query.q);

  // The address changed from outside (the Back button): the box shows it.
  if (shownQ !== query.q) {
    setShownQ(query.q);
    setText(query.q);
  }

  useEffect(() => {
    const typed = text.trim();
    if (typed === query.q) return;
    const timer = setTimeout(() => {
      onChange({ q: typed });
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [text, query.q, onChange]);

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (text.trim() !== query.q) onChange({ q: text.trim() });
  }

  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <SearchField
        aria-label="Buscar mods por nome"
        placeholder="Buscar por nome"
        value={text}
        maxLength={100}
        onChange={(event) => {
          setText(event.target.value);
        }}
        onKeyDown={handleKeyDown}
        wrapperClassName="min-w-[260px]"
      />
      <SegmentedControl
        label="Ordenar por"
        items={SORTS}
        value={query.sort}
        onChange={(sort) => {
          onChange({ sort });
        }}
        itemClassName="px-[11px] py-1.5 text-[12.5px]"
      />
      <div className="flex items-center gap-2 text-[12.5px] text-text-muted">
        <span aria-hidden>Por página</span>
        <Select
          value={String(query.perPage)}
          onValueChange={(value) => {
            onChange({ perPage: Number(value) });
          }}
        >
          <SelectTrigger
            aria-label="Por página"
            className="w-auto gap-2 rounded-sm px-2.5 py-[7px] font-mono text-[13px] font-medium"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PER_PAGE_OPTIONS.map((option) => (
              <SelectItem key={option} value={String(option)}>
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
