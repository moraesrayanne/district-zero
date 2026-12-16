import type { OnlinePlayers, ServerStatus } from '@dz/shared';
import { describe, expect, it } from 'vitest';
import {
  EMPTY_MEMORY,
  MIN_REMAINING_AFTER_CHANGE_MS,
  decide,
  type DecideInput,
  type DecideMemory,
  type Decision,
} from '.';

// The rules, in order; the first that applies decides, and every suspension, "idle" and "paused"
// forget the countdown:
//
//  1  settings.enabled = false                       off
//  2  serverStatus = offline                         suspended: controller_unreachable
//  2  serverStatus = problem                         suspended: server_problem
//  3  serverStatus is not on                         idle
//  4  writesBlocked                                  suspended: writes_blocked
//  5  operationRunning                               suspended: operation_running
//  6  backupLockHeld                                 suspended: backup_running
//  7  inBackupWindow                                 suspended: backup_window
//  8  players unknown                                suspended: players_unknown
//  9  players online                                 paused
// 10  otherwise                                      counting (shutdown when now >= until)

const MINUTE = 60_000;
const T0 = Date.parse('2026-12-16T15:00:00.000Z');
const at = (minutes: number, seconds = 0) => new Date(T0 + minutes * MINUTE + seconds * 1000);
const iso = (minutes: number, seconds = 0) => at(minutes, seconds).toISOString();

const EMPTY: OnlinePlayers = {
  certainty: 'known',
  players: [],
  emptySince: null,
  checkedAt: iso(0),
};
const emptySince = (value: string | null): OnlinePlayers => ({ ...EMPTY, emptySince: value });
const WITH_PLAYER: OnlinePlayers = {
  certainty: 'known',
  players: [{ name: 'Survivor', since: iso(-5) }],
  emptySince: null,
  checkedAt: iso(0),
};
const UNKNOWN: OnlinePlayers = { certainty: 'unknown', reason: 'STALE', checkedAt: iso(0) };

function input(overrides: Partial<DecideInput> = {}): DecideInput {
  return {
    now: at(0),
    settings: { enabled: true, minutes: 30 },
    serverStatus: 'on',
    players: EMPTY,
    operationRunning: false,
    writesBlocked: false,
    backupLockHeld: false,
    inBackupWindow: false,
    ...overrides,
  };
}

// Runs rounds one after the other, feeding the memory of each into the next.
function run(rounds: Partial<DecideInput>[], start: DecideMemory = EMPTY_MEMORY): Decision[] {
  const decisions: Decision[] = [];
  let memory = start;
  for (const round of rounds) {
    const decision = decide(input(round), memory);
    decisions.push(decision);
    memory = decision.memory;
  }
  return decisions;
}

const last = (rounds: Partial<DecideInput>[]) => run(rounds).at(-1)!;

describe('decide: one line per rule', () => {
  const NOT_ON: ServerStatus[] = ['off', 'starting', 'updating', 'stopping', 'failed'];

  it('is off when the function is off, whatever else is true', () => {
    const decision = decide(
      input({
        settings: { enabled: false, minutes: 30 },
        serverStatus: 'offline',
        writesBlocked: true,
        players: UNKNOWN,
      }),
      EMPTY_MEMORY,
    );
    expect(decision.status).toEqual({ phase: 'off' });
    expect(decision.shutdown).toBe(false);
  });

  it('suspends with controller_unreachable when the controller does not answer', () => {
    expect(decide(input({ serverStatus: 'offline' }), EMPTY_MEMORY).status).toEqual({
      phase: 'suspended',
      reason: 'controller_unreachable',
      since: iso(0),
    });
  });

  it('suspends with server_problem when the server has a problem', () => {
    expect(decide(input({ serverStatus: 'problem' }), EMPTY_MEMORY).status).toEqual({
      phase: 'suspended',
      reason: 'server_problem',
      since: iso(0),
    });
  });

  it.each(NOT_ON)('is idle when the server is %s', (serverStatus) => {
    const decision = decide(input({ serverStatus }), EMPTY_MEMORY);
    expect(decision.status).toEqual({ phase: 'idle' });
    expect(decision.shutdown).toBe(false);
  });

  it.each([
    ['writesBlocked', { writesBlocked: true }, 'writes_blocked'],
    ['operationRunning', { operationRunning: true }, 'operation_running'],
    ['backupLockHeld', { backupLockHeld: true }, 'backup_running'],
    ['inBackupWindow', { inBackupWindow: true }, 'backup_window'],
  ] as const)('suspends with %s -> %s', (_flag, patch, reason) => {
    expect(decide(input(patch), EMPTY_MEMORY).status).toEqual({
      phase: 'suspended',
      reason,
      since: iso(0),
    });
  });

  it('suspends with players_unknown when the list is not known', () => {
    expect(decide(input({ players: UNKNOWN }), EMPTY_MEMORY).status).toEqual({
      phase: 'suspended',
      reason: 'players_unknown',
      since: iso(0),
    });
  });

  it('pauses with players online', () => {
    const decision = decide(input({ players: WITH_PLAYER }), EMPTY_MEMORY);
    expect(decision.status).toEqual({ phase: 'paused' });
    expect(decision.shutdown).toBe(false);
  });

  it('counts with an empty list that is known', () => {
    const decision = decide(input(), EMPTY_MEMORY);
    expect(decision.status).toEqual({ phase: 'counting', startedAt: iso(0), until: iso(30) });
    expect(decision.shutdown).toBe(false);
  });
});

describe('decide: the order of the rules', () => {
  // Each entry is what makes its rule apply; the ones before it win when also true.
  const RULES: { name: string; patch: Partial<DecideInput>; phase: string; reason?: string }[] = [
    { name: 'off', patch: { settings: { enabled: false, minutes: 30 } }, phase: 'off' },
    {
      name: 'controller_unreachable',
      patch: { serverStatus: 'offline' },
      phase: 'suspended',
      reason: 'controller_unreachable',
    },
    {
      name: 'server_problem',
      patch: { serverStatus: 'problem' },
      phase: 'suspended',
      reason: 'server_problem',
    },
    { name: 'idle', patch: { serverStatus: 'off' }, phase: 'idle' },
    {
      name: 'writes_blocked',
      patch: { writesBlocked: true },
      phase: 'suspended',
      reason: 'writes_blocked',
    },
    {
      name: 'operation_running',
      patch: { operationRunning: true },
      phase: 'suspended',
      reason: 'operation_running',
    },
    {
      name: 'backup_running',
      patch: { backupLockHeld: true },
      phase: 'suspended',
      reason: 'backup_running',
    },
    {
      name: 'backup_window',
      patch: { inBackupWindow: true },
      phase: 'suspended',
      reason: 'backup_window',
    },
    {
      name: 'players_unknown',
      patch: { players: UNKNOWN },
      phase: 'suspended',
      reason: 'players_unknown',
    },
  ];

  // Applies this rule and every later one; the earlier ones are not applied, so this rule is the
  // first that holds. The patches go from the last to this one, so this one wins on a shared field.
  const everythingFrom = (index: number): DecideInput =>
    RULES.slice(index)
      .reverse()
      .reduce<DecideInput>(
        (acc, rule) => ({ ...acc, ...rule.patch }),
        input({ players: WITH_PLAYER }),
      );

  it.each(RULES.map((rule, index) => [rule.name, index] as const))(
    '%s wins over every rule after it, and over paused and counting',
    (_name, index) => {
      const rule = RULES[index]!;
      const decision = decide(everythingFrom(index), EMPTY_MEMORY);
      expect(decision.status.phase).toBe(rule.phase);
      if (rule.reason) expect(decision.status).toMatchObject({ reason: rule.reason });
      expect(decision.shutdown).toBe(false);
    },
  );

  it.each(RULES.slice(1, -1).map((rule, index) => [rule.name, index + 1] as const))(
    '%s wins with an empty list too (never counting)',
    (_name, index) => {
      const decision = decide({ ...everythingFrom(index), players: EMPTY }, EMPTY_MEMORY);
      expect(decision.status.phase).not.toBe('counting');
      expect(decision.status.phase).not.toBe('paused');
      expect(decision.shutdown).toBe(false);
    },
  );
});

describe('decide: the countdown', () => {
  it('starts at the first round where everything is certain, not at the old emptySince', () => {
    const [first, second] = run([
      { now: at(0), players: emptySince(iso(-120)) },
      { now: at(10), players: emptySince(iso(-120)) },
    ]);
    expect(first!.status).toMatchObject({ phase: 'counting', startedAt: iso(0), until: iso(30) });
    expect(second!.status).toMatchObject({ startedAt: iso(0), until: iso(30) });
    expect(first!.shutdown).toBe(false);
    expect(second!.shutdown).toBe(false);
  });

  it('starts at emptySince when it is later than the certainty', () => {
    const [, second] = run([{ now: at(0) }, { now: at(5), players: emptySince(iso(4)) }]);
    expect(second!.status).toMatchObject({ startedAt: iso(4), until: iso(34) });
  });

  it('uses the first good round when emptySince is null on an empty known list', () => {
    expect(last([{ now: at(7), players: emptySince(null) }]).status).toMatchObject({
      startedAt: iso(7),
      until: iso(37),
    });
  });

  it('does not shut down one second before until, and does at until', () => {
    const rounds = [{ now: at(0) }, { now: at(30, -1) }, { now: at(30) }, { now: at(45) }];
    const [, before, exact, after] = run(rounds);
    expect(before!.shutdown).toBe(false);
    expect(exact!.shutdown).toBe(true);
    expect(exact!.status).toMatchObject({ phase: 'counting', until: iso(30) });
    expect(after!.shutdown).toBe(true);
  });

  it('does not shut down on the first certain round even when emptySince is old', () => {
    expect(last([{ now: at(0), players: emptySince(iso(-600)) }]).shutdown).toBe(false);
  });

  it('restarts from zero when a player comes in and leaves', () => {
    const [, , paused, back, later, end] = run([
      { now: at(0) },
      { now: at(20) },
      { now: at(21), players: WITH_PLAYER },
      { now: at(25), players: emptySince(iso(25)) },
      { now: at(40), players: emptySince(iso(25)) },
      { now: at(55), players: emptySince(iso(25)) },
    ]);
    expect(paused!.status).toEqual({ phase: 'paused' });
    expect(paused!.memory).toEqual(EMPTY_MEMORY);
    expect(back!.status).toMatchObject({ startedAt: iso(25), until: iso(55) });
    expect(later!.shutdown).toBe(false);
    expect(end!.shutdown).toBe(true);
  });

  it.each([
    ['server not on', { serverStatus: 'starting' as const }, 'idle'],
    ['controller unreachable', { serverStatus: 'offline' as const }, 'suspended'],
    ['writes blocked', { writesBlocked: true }, 'suspended'],
    ['operation running', { operationRunning: true }, 'suspended'],
    ['backup lock held', { backupLockHeld: true }, 'suspended'],
    ['backup window', { inBackupWindow: true }, 'suspended'],
    ['players unknown', { players: UNKNOWN }, 'suspended'],
  ] as const)('restarts from zero after a round with %s', (_name, patch, phase) => {
    const [, doubt, back, late] = run([
      { now: at(0) },
      { now: at(25), ...patch },
      { now: at(26) },
      { now: at(31) },
    ]);
    expect(doubt!.status.phase).toBe(phase);
    expect(doubt!.shutdown).toBe(false);
    expect(back!.status).toMatchObject({ startedAt: iso(26), until: iso(56) });
    expect(late!.shutdown).toBe(false);
  });

  it('restarts from zero when the API restarts (empty memory)', () => {
    const decision = decide(input({ now: at(50), players: emptySince(iso(-300)) }), EMPTY_MEMORY);
    expect(decision.status).toMatchObject({ startedAt: iso(50), until: iso(80) });
    expect(decision.shutdown).toBe(false);
  });

  it('restarts after the backup window ends', () => {
    const [, inside, after] = run([
      { now: at(0) },
      { now: at(5), inBackupWindow: true },
      { now: at(130) },
    ]);
    expect(inside!.status.phase).toBe('suspended');
    expect(after!.status).toMatchObject({ startedAt: iso(130), until: iso(160) });
  });

  it('uses the minutes of the settings', () => {
    expect(last([{ now: at(0), settings: { enabled: true, minutes: 240 } }]).status).toMatchObject({
      until: iso(240),
    });
  });

  it('forgets everything when the function is turned off and on again', () => {
    const [, off, on] = run([
      { now: at(0) },
      { now: at(10), settings: { enabled: false, minutes: 30 } },
      { now: at(12) },
    ]);
    expect(off!.status).toEqual({ phase: 'off' });
    expect(on!.status).toMatchObject({ startedAt: iso(12), until: iso(42) });
  });
});

describe('decide: changing the time', () => {
  const settings = (minutes: number) => ({ enabled: true, minutes });

  it('sets until to now + 60 s when the new time is less than what already passed', () => {
    const [, , changed] = run([
      { now: at(0) },
      { now: at(20) },
      { now: at(25), settings: settings(10) },
    ]);
    expect(changed!.status).toMatchObject({ startedAt: iso(0), until: iso(25, 60) });
    expect(changed!.shutdown).toBe(false);
    expect(new Date(changed!.memory.lastUntil!).getTime() - at(25).getTime()).toBe(
      MIN_REMAINING_AFTER_CHANGE_MS,
    );
  });

  it('shuts down 60 s after that change, not before', () => {
    const [, , , before, after] = run([
      { now: at(0) },
      { now: at(20) },
      { now: at(25), settings: settings(10) },
      { now: at(25, 59), settings: settings(10) },
      { now: at(26), settings: settings(10) },
    ]);
    expect(before!.shutdown).toBe(false);
    expect(after!.shutdown).toBe(true);
  });

  it('uses the new time from the start when there is still more than 60 s left', () => {
    const [, changed] = run([{ now: at(0) }, { now: at(5), settings: settings(15) }]);
    expect(changed!.status).toMatchObject({ startedAt: iso(0), until: iso(15) });
  });

  it('moves until when the time grows', () => {
    const [, changed] = run([{ now: at(0) }, { now: at(5), settings: settings(60) }]);
    expect(changed!.status).toMatchObject({ until: iso(60) });
  });

  it('does not use the 60 s margin when the countdown did not exist yet', () => {
    expect(last([{ now: at(0), players: emptySince(iso(0)) }]).status).toMatchObject({
      until: iso(30),
    });
  });

  it('keeps the same time unchanged when the minutes did not change', () => {
    const [, again] = run([{ now: at(0) }, { now: at(29), settings: settings(30) }]);
    expect(again!.status).toMatchObject({ until: iso(30) });
  });
});

describe('decide: the suspension since', () => {
  it('keeps since while the reason stays, and changes it with the reason', () => {
    const [first, same, other, ended] = run([
      { now: at(0), backupLockHeld: true },
      { now: at(1), backupLockHeld: true },
      { now: at(2), operationRunning: true },
      { now: at(3) },
    ]);
    expect(first!.status).toMatchObject({ reason: 'backup_running', since: iso(0) });
    expect(same!.status).toMatchObject({ reason: 'backup_running', since: iso(0) });
    expect(other!.status).toMatchObject({ reason: 'operation_running', since: iso(2) });
    expect(ended!.memory.suspension).toBeNull();
  });
});

describe('decide: the clock going backwards', () => {
  it('never moves until back inside the same countdown', () => {
    const [, back] = run([{ now: at(10), players: emptySince(iso(10)) }, { now: at(5) }]);
    expect(back!.status).toMatchObject({ until: iso(40) });
    expect(back!.shutdown).toBe(false);
  });

  it('keeps until when emptySince moves earlier', () => {
    const [, again] = run([
      { now: at(10), players: emptySince(iso(10)) },
      { now: at(12), players: emptySince(iso(2)) },
    ]);
    expect(again!.status).toMatchObject({ until: iso(40) });
  });
});

describe('decide: invalid input', () => {
  it('throws on an invalid now', () => {
    expect(() => decide(input({ now: new Date('nope') }), EMPTY_MEMORY)).toThrow(RangeError);
  });

  it('throws on an invalid emptySince', () => {
    expect(() => decide(input({ players: emptySince('nope') }), EMPTY_MEMORY)).toThrow(RangeError);
  });
});

describe('decide: shutdown is only ever true together with counting', () => {
  const STATUSES: ServerStatus[] = [
    'off',
    'updating',
    'starting',
    'on',
    'stopping',
    'failed',
    'problem',
    'offline',
  ];
  const PLAYERS = [EMPTY, emptySince(iso(-600)), WITH_PLAYER, UNKNOWN];
  const BOOLEANS = [false, true];
  // A memory of a countdown that is long over, so a counting round would shut down.
  const OVERDUE: DecideMemory = {
    certainSince: at(-600),
    lastUntil: at(-570),
    lastMinutes: 30,
    suspension: null,
  };

  it('holds for every combination of the inputs', () => {
    let counting = 0;
    let total = 0;
    for (const memory of [EMPTY_MEMORY, OVERDUE]) {
      for (const enabled of BOOLEANS) {
        for (const serverStatus of STATUSES) {
          for (const players of PLAYERS) {
            for (const operationRunning of BOOLEANS) {
              for (const writesBlocked of BOOLEANS) {
                for (const backupLockHeld of BOOLEANS) {
                  for (const inBackupWindow of BOOLEANS) {
                    const decision = decide(
                      input({
                        settings: { enabled, minutes: 30 },
                        serverStatus,
                        players,
                        operationRunning,
                        writesBlocked,
                        backupLockHeld,
                        inBackupWindow,
                      }),
                      memory,
                    );
                    total += 1;
                    if (decision.status.phase === 'counting') counting += 1;
                    if (!decision.shutdown) continue;
                    expect(decision.status.phase).toBe('counting');
                    expect(enabled).toBe(true);
                    expect(serverStatus).toBe('on');
                    expect(players.certainty).toBe('known');
                    expect(
                      operationRunning || writesBlocked || backupLockHeld || inBackupWindow,
                    ).toBe(false);
                    expect(memory).toBe(OVERDUE);
                  }
                }
              }
            }
          }
        }
      }
    }
    expect(total).toBe(2 * 2 * 8 * 4 * 16);
    // The only way to count is on / known / no doubt / empty: 2 lists x 2 memories.
    expect(counting).toBe(4);
  });
});
