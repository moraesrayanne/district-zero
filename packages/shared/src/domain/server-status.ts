// The vocabulary of the server state machine (Specs, sections 2 and 3). "offline" is a state of
// the dashboard (no contact with the server), not of the game.
export const SERVER_STATUSES = [
  'off',
  'updating',
  'starting',
  'on',
  'stopping',
  'failed',
  'problem',
  'offline',
] as const;

export type ServerStatus = (typeof SERVER_STATUSES)[number];

export const START_STEPS = ['init', 'update', 'loadWorld', 'ready'] as const;

export type StartStep = (typeof START_STEPS)[number];

export const STATE_TONES = ['off', 'updating', 'transition', 'on', 'fault'] as const;

export type StateTone = (typeof STATE_TONES)[number];

export const statusTone: Record<ServerStatus, StateTone> = {
  off: 'off',
  offline: 'off',
  updating: 'updating',
  starting: 'transition',
  stopping: 'transition',
  on: 'on',
  failed: 'fault',
  problem: 'fault',
};

// What the executor of power operations runs (ADR-0003). `write` and `recover` come from other
// modules through the same executor.
export const OPERATION_KINDS = ['start', 'stop', 'restart', 'recover', 'write'] as const;

export type OperationKind = (typeof OPERATION_KINDS)[number];
