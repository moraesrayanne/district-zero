import type { PlayerSession } from '@dz/shared';

import {
  formatDateTime,
  formatDuration,
  formatTime,
  isSameDayInSaoPaulo,
} from '@/shared/utils/datetime';

function Initial({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className="grid size-[30px] flex-none place-items-center rounded-full bg-avatar text-[12px] font-medium"
    >
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

// One visit: who, when they came in and when they left (with the day when it is another one), or
// "online agora" while the leave is empty. The server time measures the open visit, so the clock
// of the browser is never trusted. Nothing here but the name and the two times.
export function PlayerVisit({ visit, serverNow }: { visit: PlayerSession; serverNow: string }) {
  const { name, joinedAt, leftAt } = visit;
  const online = leftAt === null;
  const end = leftAt ?? serverNow;
  const duration = formatDuration(new Date(end).getTime() - new Date(joinedAt).getTime());

  return (
    <li className="grid grid-cols-[30px_1fr_auto] items-center gap-3 border-b border-hover py-3">
      <Initial name={name} />
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold">{name}</p>
        <p className="mt-0.5 text-[13px] text-text-muted">
          {online ? (
            <>
              <span className="font-medium text-success">online agora</span>
              {' · há '}
              {duration}
            </>
          ) : (
            duration
          )}
        </p>
      </div>
      <p className="font-mono text-[12.5px] text-text-muted">
        <time dateTime={joinedAt} title={formatDateTime(joinedAt)}>
          <span className="sr-only">Entrou às </span>
          {formatTime(joinedAt)}
        </time>
        <span aria-hidden> – </span>
        {leftAt ? (
          <time dateTime={leftAt} title={formatDateTime(leftAt)}>
            <span className="sr-only">, saiu </span>
            {isSameDayInSaoPaulo(joinedAt, leftAt) ? (
              <>
                <span className="sr-only">às </span>
                {formatTime(leftAt)}
              </>
            ) : (
              formatDateTime(leftAt)
            )}
          </time>
        ) : (
          <span className="sr-only">, ainda online</span>
        )}
      </p>
    </li>
  );
}
