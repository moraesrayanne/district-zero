import type { ServerStatus, StartStep } from '@dz/shared';

import type { DashboardSnapshot } from './types';

// Section 3 of the Specs, one case per row of its table. The progress goes by steps, never by a
// percent, and "offline" is a state of the dashboard that returns to the last known state.
export type DashboardEvent =
  | { type: 'START' }
  | { type: 'UPDATE_NEEDED' }
  // The other branch of "Só se houver versão ou mod novo; senão pula para loadWorld".
  | { type: 'UPDATE_SKIPPED' }
  | { type: 'UPDATED' }
  | { type: 'READY' }
  | { type: 'ERROR'; logLines: string[] }
  | { type: 'STOP' }
  | { type: 'RESTART' }
  | { type: 'IDLE_TIMEOUT' }
  | { type: 'HEALTH_FAIL' }
  | { type: 'STOPPED' }
  | { type: 'CONNECTION_LOST' }
  | { type: 'CONNECTION_RESTORED' }
  | { type: 'STARTED_OUTSIDE' };

const RUNNING: readonly ServerStatus[] = ['on', 'problem'];

// The machine keeps no timer of its own: a step lasts from the event that began it to the one
// that ended it, by the clock the events carry.
function elapsed(at: string, since: string | null): number {
  if (!since) return 0;
  return Math.max(0, new Date(at).getTime() - new Date(since).getTime());
}

export function canStart(snapshot: DashboardSnapshot): boolean {
  return !snapshot.backup.running && (snapshot.status === 'off' || snapshot.status === 'failed');
}

export function canRun(snapshot: DashboardSnapshot): boolean {
  return !snapshot.backup.running && RUNNING.includes(snapshot.status);
}

// An event that does not fit the current state changes nothing, as a late message would.
export function reduce(
  snapshot: DashboardSnapshot,
  event: DashboardEvent,
  at: string,
): DashboardSnapshot {
  const next = applyEvent(snapshot, event, at);
  return next === snapshot ? snapshot : { ...next, now: at };
}

function applyEvent(s: DashboardSnapshot, event: DashboardEvent, at: string): DashboardSnapshot {
  switch (event.type) {
    case 'START':
      if (!canStart(s)) return s;
      return startSequence(s, at);

    case 'UPDATE_NEEDED':
      if (s.status !== 'starting' || s.step !== 'init') return s;
      return finishStep(s, at, 'updating', 'update');

    case 'UPDATE_SKIPPED':
      if (s.status !== 'starting' || s.step !== 'init') return s;
      return finishStep(s, at, 'starting', 'loadWorld');

    case 'UPDATED':
      if (s.status !== 'updating') return s;
      return finishStep(s, at, 'starting', 'loadWorld');

    case 'READY':
      if (s.status !== 'starting' || s.step !== 'loadWorld') return s;
      // The pending changes were written before the server turned on: now they are in effect.
      return {
        ...s,
        status: 'on',
        step: 'ready',
        stepDurations: { ...s.stepDurations, loadWorld: elapsed(at, s.stepStartedAt) },
        stepStartedAt: null,
        startedAt: at,
        lastOnAt: at,
        externalStart: false,
        unresponsiveSince: null,
        pending: [],
        restarting: false,
        autoShutdown: s.autoShutdown.enabled
          ? { ...s.autoShutdown, remainingMin: s.autoShutdown.minutes, countdownStartedAt: at }
          : s.autoShutdown,
      };

    case 'ERROR':
      if (s.status !== 'starting' && s.status !== 'updating') return s;
      return {
        ...s,
        status: 'failed',
        stepStartedAt: null,
        restarting: false,
        failure: { at, step: s.step },
        recentLog: event.logLines.slice(-4),
      };

    case 'STOP':
      if (!RUNNING.includes(s.status)) return s;
      return { ...s, status: 'stopping', stopReason: 'manual' };

    case 'RESTART':
      if (!RUNNING.includes(s.status)) return s;
      return { ...s, status: 'stopping', stopReason: 'manual', restarting: true };

    case 'IDLE_TIMEOUT':
      // Paused while anyone is online, and never without the setting on.
      if (s.status !== 'on' || s.players.length > 0 || !s.autoShutdown.enabled) return s;
      return { ...s, status: 'stopping', stopReason: 'idle' };

    case 'HEALTH_FAIL':
      if (s.status !== 'on') return s;
      return { ...s, status: 'problem', unresponsiveSince: at };

    case 'STOPPED':
      if (s.status !== 'stopping') return s;
      return stopped(s, at);

    case 'CONNECTION_LOST':
      if (s.status === 'offline') return s;
      return { ...s, status: 'offline', resumeStatus: s.status, lastResponseAt: at };

    case 'CONNECTION_RESTORED':
      if (s.status !== 'offline') return s;
      return { ...s, status: s.resumeStatus ?? 'off', resumeStatus: null };

    case 'STARTED_OUTSIDE':
      if (s.status !== 'off' && s.status !== 'failed' && s.status !== 'on') return s;
      return {
        ...s,
        status: 'on',
        step: 'ready',
        startedAt: s.status === 'on' ? s.startedAt : at,
        lastOnAt: at,
        failure: null,
        externalStart: s.pending.length > 0,
      };
  }
}

function startSequence(s: DashboardSnapshot, at: string): DashboardSnapshot {
  return {
    ...s,
    status: 'starting',
    step: 'init',
    stepDurations: {},
    stepStartedAt: at,
    failure: null,
    externalStart: false,
    unresponsiveSince: null,
    resumeStatus: null,
  };
}

function finishStep(
  s: DashboardSnapshot,
  at: string,
  status: 'starting' | 'updating',
  step: StartStep,
): DashboardSnapshot {
  const finished = s.step;
  return {
    ...s,
    status,
    step,
    stepDurations: { ...s.stepDurations, [finished]: elapsed(at, s.stepStartedAt) },
    stepStartedAt: at,
  };
}

function stopped(s: DashboardSnapshot, at: string): DashboardSnapshot {
  const base: DashboardSnapshot = {
    ...s,
    startedAt: null,
    stoppedAt: at,
    lastOnAt: at,
    players: [],
    unresponsiveSince: null,
    externalStart: false,
    autoShutdown: { ...s.autoShutdown, remainingMin: null, countdownStartedAt: null },
  };
  // A restart goes on to the next start with no pause in "Desligado".
  return s.restarting
    ? startSequence({ ...base, restarting: false }, at)
    : { ...base, status: 'off' };
}
