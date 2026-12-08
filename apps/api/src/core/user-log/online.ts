import { type OnlineMap, type UserLogEvent } from './types';

// Who is online after these events. A join adds, a leave removes, and a second join of someone
// already there keeps the first `since`. The map that comes in is not changed.
export function applyEvents(online: OnlineMap, events: readonly UserLogEvent[]): OnlineMap {
  const next = new Map(online);
  for (const event of events) {
    if (event.kind === 'left') {
      next.delete(event.key);
      continue;
    }
    if (next.has(event.key)) continue;
    next.set(event.key, { name: event.name, since: event.at });
  }
  return next;
}
