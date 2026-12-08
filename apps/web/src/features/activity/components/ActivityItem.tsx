import { authorName } from '@/shared/utils/author';
import { cn } from '@/shared/utils/cn';

import type { ActivityEntry, ActivityKind } from '../types';

import { GearIcon, KindIcon } from './icons';

// The color of the kind badge. A failed backup turns it red, whatever the kind says.
const KIND_BADGE: Record<ActivityKind | 'failed', string> = {
  power: 'bg-text text-bg',
  mod: 'bg-avatar text-text',
  world: 'bg-mark-changed text-bg',
  backup: 'bg-avatar text-text',
  failed: 'bg-danger text-danger-solid-fg',
};

function Avatar({ entry }: { entry: ActivityEntry }) {
  const { author } = entry;
  const badge = entry.failed ? 'failed' : entry.kind;

  return (
    <span className="relative size-[30px]">
      {author.kind === 'user' ? (
        <span
          aria-hidden
          className="grid size-[30px] place-items-center rounded-full bg-avatar text-xs font-semibold"
        >
          {author.name.charAt(0)}
        </span>
      ) : (
        // Square and dashed: the automatic actions never look like a person.
        <span
          role="img"
          aria-label="Sistema"
          className="grid size-[30px] place-items-center rounded-[8px] border border-dashed border-text-subtle text-text-soft"
        >
          <GearIcon />
        </span>
      )}
      <span
        aria-hidden
        className={cn(
          'absolute -right-1 -bottom-1 grid size-4 place-items-center rounded-full border-2 border-bg',
          KIND_BADGE[badge],
        )}
      >
        <KindIcon kind={badge} />
      </span>
    </span>
  );
}

// One line of the timeline (ActivityItem in the Specs): who did what, with the detail and, for
// the world options, the before and after of each one. Never an IP.
export function ActivityItem({ entry }: { entry: ActivityEntry }) {
  const { author, time, text, detail, diff } = entry;

  return (
    <li className="grid grid-cols-[52px_32px_1fr] items-start gap-3 border-b border-hover py-3">
      <span className="pt-1.5 font-mono text-[12.5px] text-text-muted">{time}</span>
      <Avatar entry={entry} />
      <div className="min-w-0">
        <p className="text-sm leading-[1.45]">
          <b className={cn('font-semibold', author.kind === 'system' && 'text-text-soft')}>
            {authorName(author)}
          </b>{' '}
          {text}
        </p>
        {detail && <p className="mt-0.5 text-[13px] leading-[1.5] text-text-muted">{detail}</p>}
        {diff && (
          <ul className="mt-2 rounded-[8px] border border-divider bg-surface-1">
            {diff.map((line) => (
              <li
                key={line.name}
                className="-mb-px flex items-center gap-2 border-b border-hover px-2.5 py-[7px] text-[12.5px]"
              >
                <span className="min-w-[170px] text-text-soft">{line.name}</span>
                <span className="text-text-muted line-through decoration-text-subtle">
                  <span className="sr-only">antes: </span>
                  {line.before}
                </span>
                <span aria-hidden className="text-text-faint">
                  →
                </span>
                <span>
                  <span className="sr-only">depois: </span>
                  {line.after}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}
