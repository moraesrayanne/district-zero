import { describe, expect, it } from 'vitest';
import { readSampleLines } from '../../test-support/log-samples';
import { applyEvents, parseUserLog, type OnlineMap, type UserLogEvent } from '.';

const KEY_1 = '76561190000000001';
const KEY_2 = '76561190000000002';
const EMPTY: OnlineMap = new Map();

const at = (iso: string) => new Date(iso);

function joined(key: string, name: string, when: string): UserLogEvent {
  return { kind: 'joined', key, name, at: at(when) };
}

function left(key: string, name: string, when: string): UserLogEvent {
  return { kind: 'left', key, name, at: at(when) };
}

const line = (text: string, stamp = '05-12-26 20:31:24.867') => `[${stamp}] ${text}`;
const JOIN = `${KEY_1} "Jogador1" fully connected (6129,5254,0).`;
const LEAVE = `${KEY_1} "Jogador1" disconnected player (6129,5254,0).`;

describe('parseUserLog with the real samples', () => {
  it('reads the three sessions of the first file', () => {
    const { events, ignored } = parseUserLog(
      readSampleLines('players', '2026-12-05_18-43_user.txt').join('\n'),
    );

    expect(ignored).toBe(0);
    expect(events.map((event) => `${event.kind} ${event.name} ${event.at.toISOString()}`)).toEqual([
      'joined Jogador1 2026-12-05T18:58:15.426Z',
      'left Jogador1 2026-12-05T18:59:45.613Z',
      'joined Jogador1 2026-12-05T19:03:59.023Z',
      'left Jogador1 2026-12-05T19:05:13.852Z',
      'joined Jogador1 2026-12-05T20:15:06.153Z',
      'left Jogador1 2026-12-05T20:15:55.214Z',
    ]);
    expect(new Set(events.map((event) => event.key))).toEqual(new Set([KEY_1]));
  });

  it('reads the two players of the current file, in the order of the file', () => {
    const { events, ignored } = parseUserLog(
      readSampleLines('players', '2026-12-05_20-26_user.txt').join('\n'),
    );

    expect(ignored).toBe(0);
    expect(events.map((event) => [event.kind, event.key, event.name])).toEqual([
      ['joined', KEY_1, 'Jogador1'],
      ['left', KEY_1, 'Jogador1'],
      ['joined', KEY_2, 'Jogador2'],
      ['left', KEY_2, 'Jogador2'],
    ]);
  });

  it('leaves nobody online after the whole of a file', () => {
    const { events } = parseUserLog(
      readSampleLines('players', '2026-12-05_20-26_user.txt').join('\n'),
    );

    expect(applyEvents(EMPTY, events).size).toBe(0);
  });
});

describe('parseUserLog', () => {
  it('skips the lines that are neither a join nor a leave, without counting them', () => {
    const text = [
      line('Connection add index=0 guid=1 id=null.'),
      line(`${KEY_1} "Jogador1" attempting to join.`),
      line(`${KEY_1} "Jogador1" allowed to join.`),
      line('player Jogador1 loading time was: 12247 ms.'),
      line('Connection disconnect index=0 guid=1 id=76561190000000001.'),
    ].join('\n');

    expect(parseUserLog(text)).toEqual({ events: [], ignored: 0 });
  });

  it('accepts \\r\\n, a missing last newline and blank lines', () => {
    const text = `${line(JOIN)}\r\n\r\n${line(LEAVE, '05-12-26 20:35:00.000')}`;

    const { events, ignored } = parseUserLog(text);

    expect(events.map((event) => event.kind)).toEqual(['joined', 'left']);
    expect(ignored).toBe(0);
  });

  it('keeps the accents and the spaces of a name', () => {
    const text = line(`${KEY_2} "José da Conceição" fully connected (1,2,0).`);

    expect(parseUserLog(text).events).toEqual([
      { kind: 'joined', key: KEY_2, name: 'José da Conceição', at: at('2026-12-05T20:31:24.867Z') },
    ]);
  });

  it('counts what is malformed in ignored and keeps reading', () => {
    const text = [
      'a line with no timestamp',
      line(`${KEY_1} fully connected (1,2,0).`),
      line(`${KEY_1} "Jogador1" disconnected player.`),
      line(JOIN, '31-02-26 20:31:24.867'),
      line(JOIN),
    ].join('\n');

    const { events, ignored } = parseUserLog(text);

    expect(ignored).toBe(4);
    expect(events).toHaveLength(1);
  });

  it('turns a byte that is not UTF-8 into the replacement character, without failing', () => {
    const text = Buffer.from(
      line(`${KEY_1} "Jog\xe3dor" fully connected (1,2,0).`),
      'latin1',
    ).toString('utf8');

    expect(parseUserLog(text).events[0]?.name).toContain('\uFFFD');
  });
});

describe('applyEvents', () => {
  it('adds a join and removes a leave', () => {
    const online = applyEvents(EMPTY, [joined(KEY_1, 'Jogador1', '2026-12-05T20:00:00.000Z')]);

    expect([...online.values()]).toEqual([
      { name: 'Jogador1', since: at('2026-12-05T20:00:00.000Z') },
    ]);
    expect(applyEvents(online, [left(KEY_1, 'Jogador1', '2026-12-05T20:10:00.000Z')]).size).toBe(0);
  });

  it('keeps the first since when the join comes again', () => {
    const online = applyEvents(EMPTY, [
      joined(KEY_1, 'Jogador1', '2026-12-05T20:00:00.000Z'),
      joined(KEY_1, 'Jogador1', '2026-12-05T20:05:00.000Z'),
    ]);

    expect(online.get(KEY_1)?.since).toEqual(at('2026-12-05T20:00:00.000Z'));
  });

  it('ignores a leave of someone who never came in', () => {
    expect(applyEvents(EMPTY, [left(KEY_2, 'Jogador2', '2026-12-05T20:00:00.000Z')]).size).toBe(0);
  });

  it('shows twice two players that share a name and differ in key', () => {
    const online = applyEvents(EMPTY, [
      joined(KEY_1, 'Jogador1', '2026-12-05T20:00:00.000Z'),
      joined(KEY_2, 'Jogador1', '2026-12-05T20:01:00.000Z'),
    ]);

    expect([...online.values()].map((entry) => entry.name)).toEqual(['Jogador1', 'Jogador1']);
  });

  it('does not change the map that came in', () => {
    const before: OnlineMap = new Map([
      [KEY_1, { name: 'Jogador1', since: at('2026-12-05T20:00:00.000Z') }],
    ]);

    applyEvents(before, [left(KEY_1, 'Jogador1', '2026-12-05T20:10:00.000Z')]);

    expect(before.size).toBe(1);
  });
});
