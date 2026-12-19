import { formatDateTime, formatTime } from '@/shared/utils/datetime';
import { cn } from '@/shared/utils/cn';

import type { TimelineItem } from '../api';
import { authorLabel } from '../utils/author';
import { describeActivity } from '../utils/describe';

import { AuthorAvatar } from './AuthorAvatar';

// One line of the timeline: the time (with the full date for whoever needs it), the avatar, who
// did what and, when there is one, the detail. Nothing here is HTML: the texts of the details are
// plain text. Never an IP.
export function ActivityItem({ item }: { item: TimelineItem }) {
  const { text, detail, kind, failed, options, more } = describeActivity(
    item.action,
    item.details,
    item.author,
  );

  return (
    <li className="grid grid-cols-[52px_32px_1fr] items-start gap-3 border-b border-hover py-3">
      <time
        dateTime={item.at}
        title={formatDateTime(item.at)}
        className="pt-1.5 font-mono text-[12.5px] text-text-muted"
      >
        {formatTime(item.at)}
        <span className="sr-only">, {formatDateTime(item.at)}</span>
      </time>
      <AuthorAvatar author={item.author} kind={kind} failed={failed} />
      <div className="min-w-0">
        <p className="text-sm leading-[1.45]">
          <b
            className={cn(
              'font-semibold',
              item.author.kind === 'system' && 'text-text-soft',
              item.author.kind === 'unknown' && 'text-text-muted italic',
            )}
          >
            {authorLabel(item.author)}
          </b>{' '}
          {text}
        </p>
        {detail && <p className="mt-0.5 text-[13px] leading-[1.5] text-text-muted">{detail}</p>}
        {options && (
          <ul aria-label="Opções do Mundo" className="mt-1 flex flex-col gap-0.5 text-[13px]">
            {options.map(({ name, before, after }, index) => (
              <li key={`${name}-${index}`} className="leading-[1.5] text-text-muted">
                <span className="text-text-soft">{name}</span>
                {before !== undefined && after !== undefined && (
                  <>
                    {': '}
                    <span className="line-through decoration-text-subtle">{before}</span>
                    <span aria-hidden> → </span>
                    <span className="sr-only"> para </span>
                    <span className="text-text-soft">{after}</span>
                  </>
                )}
              </li>
            ))}
            {more !== undefined && <li className="text-text-faint">e mais {more}</li>}
          </ul>
        )}
      </div>
    </li>
  );
}
