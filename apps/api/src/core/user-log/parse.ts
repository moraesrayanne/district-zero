import { type ParsedUserLog, type UserLogEvent } from './types';

// [05-12-26 20:31:24.867] day-month-year with two digits, then the time to the millisecond.
// Sample: players/2026-12-05_20-26_user.txt, line 1.
const LINE = /^\[(\d{2})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})\.(\d{3})\] (.*)$/;

// Sample: 76561190000000001 "Jogador1" fully connected (6129,5254,0).  (line 6)
// The player is online only now: "allowed to join" comes before the world is loaded.
const JOINED = /^(\d+) "(.+)" fully connected \(-?\d+,-?\d+,-?\d+\)\.?$/;

// Sample: 76561190000000001 "Jogador1" disconnected player (6129,5254,0).  (line 9)
const LEFT = /^(\d+) "(.+)" disconnected player \(-?\d+,-?\d+,-?\d+\)\.?$/;

function toDate(head: RegExpExecArray): Date | null {
  const [day, month, year, hour, minute, second, millisecond] = head.slice(1, 8).map(Number);
  if (
    day === undefined ||
    month === undefined ||
    year === undefined ||
    hour === undefined ||
    minute === undefined ||
    second === undefined ||
    millisecond === undefined
  ) {
    return null;
  }
  const at = new Date(Date.UTC(2000 + year, month - 1, day, hour, minute, second, millisecond));
  // Date.UTC rolls 31-02 over to March: a date that does not exist is a malformed line.
  if (at.getUTCDate() !== day || at.getUTCMonth() !== month - 1) return null;
  return at;
}

function toEvent(
  kind: UserLogEvent['kind'],
  match: RegExpExecArray,
  at: Date,
): UserLogEvent | null {
  const [, key, name] = match;
  if (key === undefined || name === undefined) return null;
  return { kind, key, name, at };
}

// Text of a *_user.txt to the joins and leaves in it, in the order of the file. Any other kind
// of line is skipped without a word; only what claims to be a join or a leave and is not
// well formed, or a line with no timestamp, counts in `ignored`.
export function parseUserLog(text: string): ParsedUserLog {
  const events: UserLogEvent[] = [];
  let ignored = 0;

  for (const raw of text.split('\n')) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (line.trim() === '') continue;

    const head = LINE.exec(line);
    if (!head) {
      ignored += 1;
      continue;
    }
    const message = head[8] ?? '';
    const wantsJoin = message.includes('fully connected');
    const wantsLeave = message.includes('disconnected player');
    if (!wantsJoin && !wantsLeave) continue;

    const at = toDate(head);
    const match = wantsJoin ? JOINED.exec(message) : LEFT.exec(message);
    const event = at && match ? toEvent(wantsJoin ? 'joined' : 'left', match, at) : null;
    if (event === null) {
      ignored += 1;
      continue;
    }
    events.push(event);
  }
  return { events, ignored };
}
