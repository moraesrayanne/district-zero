import { useMemo } from 'react';

import type { TimelineItem } from '../api';
import { groupByDay } from '../utils/days';

import { ActivityItem } from './ActivityItem';

// The days, newest first; each one is a section with its heading and a list. The key of an item is
// its id, so new actions at the top do not remount the ones being read.
export function ActivityTimeline({ items }: { items: readonly TimelineItem[] }) {
  const days = useMemo(() => groupByDay(items, new Date()), [items]);

  return (
    <>
      {days.map((day) => (
        <section key={day.label} aria-label={day.label}>
          <h2 className="mt-2 mb-1.5 text-[13px] font-semibold text-text-muted">{day.label}</h2>
          <ol>
            {day.items.map((item) => (
              <ActivityItem key={item.id} item={item} />
            ))}
          </ol>
        </section>
      ))}
    </>
  );
}
