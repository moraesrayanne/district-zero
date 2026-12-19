import type { Author } from '@dz/shared';

import type { DashboardSnapshot, OnlinePlayer, PendingChange } from '../types';

// Sample data, all of it from the design (docs/design). Nothing here comes from a real server:
// the names, the times and the numbers are the ones of the screens.

// The clock of the design: 20:41 on 5 December. Brazil has no daylight saving time, so -03:00.
export const SAMPLE_NOW = '2026-12-05T20:41:00-03:00';

export function sampleTime(hour: number, minute: number, day = 5): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `2026-12-${pad(day)}T${pad(hour)}:${pad(minute)}:00-03:00`;
}

export const RAY: Author = { kind: 'user', id: 1, name: 'Ray' };
export const JACK: Author = { kind: 'user', id: 2, name: 'Jack' };

const ROSTER: OnlinePlayer[] = [
  { name: 'Ray', joinedAt: sampleTime(19, 39) },
  { name: 'Jack', joinedAt: sampleTime(20, 0) },
  { name: 'Bea', joinedAt: sampleTime(20, 23) },
  { name: 'Teco', joinedAt: sampleTime(20, 35) },
];

export function samplePlayers(count: number): OnlinePlayer[] {
  return ROSTER.slice(0, count);
}

const RAY_CHANGE: Omit<PendingChange, 'mine'> = {
  id: 'ray-world',
  author: RAY,
  summary: 'alterou 3 opções do mundo',
  keys: ['NightLength', 'WaterShut', 'Helicopter'],
  at: sampleTime(20, 29),
};

const JACK_CHANGE: Omit<PendingChange, 'mine'> = {
  id: 'jack-mod',
  author: JACK,
  summary: "instalou '69 Ford Mustang",
  keys: ['2 Mod IDs'],
  at: sampleTime(20, 38),
};

export type PendingPreset = 'none' | 'ray' | 'jack' | 'both';

// `viewer` is the administrator who is looking: the changes of the other one are "não é sua".
export function samplePending(
  preset: PendingPreset,
  viewer: 'Ray' | 'Jack' = 'Ray',
): PendingChange[] {
  const own = (change: Omit<PendingChange, 'mine'>): PendingChange => ({
    ...change,
    mine: change.author.kind === 'user' && change.author.name === viewer,
  });
  if (preset === 'none') return [];
  if (preset === 'ray') return [own(RAY_CHANGE)];
  if (preset === 'jack') return [own(JACK_CHANGE)];
  return [own(RAY_CHANGE), own(JACK_CHANGE)];
}

// The server of the design: powered on for 2 h 14 min, one change of Ray's waiting.
export function createSampleSnapshot(
  overrides: Partial<DashboardSnapshot> = {},
): DashboardSnapshot {
  return {
    status: 'on',
    step: 'ready',
    stepDurations: {},
    stepStartedAt: null,
    now: SAMPLE_NOW,
    gameVersion: '42.13.1',
    newVersion: '42.13.2',
    modDownloads: 1,
    startedAt: sampleTime(18, 27),
    startedApprox: false,
    stoppedAt: null,
    stopReason: null,
    lastOnAt: sampleTime(17, 40),
    externalStart: false,
    failure: null,
    recentLog: [],
    unresponsiveSince: null,
    lastResponseAt: sampleTime(14, 32),
    resumeStatus: null,
    restarting: false,
    operation: null,
    simulated: false,
    writes: { blocked: false },
    maxPlayers: 4,
    players: samplePlayers(2),
    playersConfirmed: true,
    pending: samplePending('ray'),
    backup: { running: false, failure: null },
    autoShutdown: {
      enabled: true,
      minutes: 30,
      remainingMin: 18,
      countdownStartedAt: sampleTime(20, 41),
    },
    metrics: {
      cpu: { percent: 38, cores: 4 },
      memory: { usedGb: 5.2, totalGb: 8 },
      disk: { usedGb: 41, totalGb: 80 },
      network: { upMBps: 0.9, downMBps: 0.5 },
      sparklines: {
        cpu: [29, 43, 36, 68, 54, 61, 46, 75, 64],
        mem: [36, 39, 46, 50, 57, 57, 61],
        disk: [46, 50],
        net: [21, 50, 29, 57, 36, 71, 43, 57, 50],
      },
    },
    mods: { installed: 12, downloadOnStart: "'69 Ford Mustang" },
    world: { options: 330, changedFromDefault: 11 },
    lastActivity: { summary: "Jack instalou '69 Ford Mustang", at: sampleTime(20, 38) },
    ...overrides,
  };
}
