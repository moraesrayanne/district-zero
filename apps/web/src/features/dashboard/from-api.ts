import type { OnlinePlayers, ServerState, StartStep } from '@dz/shared';

import { createSampleSnapshot } from './mock/data';
import type { DashboardSnapshot, OnlinePlayer } from './types';

// What the state API does not tell yet stays as the sample shows it: the metrics (E8), the
// shutdown timer (F2), the pending changes (E7-08) and the shortcuts. The rest is the real server.

function gameVersionOf(game: ServerState['game']): string {
  return game === null ? 'Versão desconhecida' : `build ${game.buildId}`;
}

function playersOf(list: OnlinePlayers | null, fallback: OnlinePlayer[], now: string) {
  if (list === null || list.certainty === 'unknown') return list === null ? fallback : [];
  return list.players.map((player) => ({ name: player.name, joinedAt: player.since ?? now }));
}

function isLoading(status: ServerState['status']): boolean {
  return status === 'starting' || status === 'updating';
}

// How long each step took, worked out from when the step changed: the state only says which one
// is the current.
function stepTimes(
  previous: DashboardSnapshot | null,
  state: ServerState,
  step: StartStep,
): Pick<DashboardSnapshot, 'stepDurations' | 'stepStartedAt'> {
  if (!isLoading(state.status)) return { stepDurations: {}, stepStartedAt: null };
  const same = previous !== null && isLoading(previous.status);
  if (!same) return { stepDurations: {}, stepStartedAt: state.observedAt };
  if (previous.step === step) {
    return { stepDurations: previous.stepDurations, stepStartedAt: previous.stepStartedAt };
  }
  const startedAt = previous.stepStartedAt;
  const took = startedAt === null ? 0 : Date.parse(state.observedAt) - Date.parse(startedAt);
  return {
    stepDurations: { ...previous.stepDurations, [previous.step]: Math.max(0, took) },
    stepStartedAt: state.observedAt,
  };
}

export interface FromApiInput {
  state: ServerState;
  // null: not read (yet); the players of the previous snapshot stay.
  players: OnlinePlayers | null;
  previous: DashboardSnapshot | null;
}

export function snapshotFromApi({ state, players, previous }: FromApiInput): DashboardSnapshot {
  const base = previous ?? createSampleSnapshot({ pending: [], lastOnAt: null });
  const step = state.step ?? 'init';
  const live = state.status === 'on' || state.status === 'problem' || state.status === 'stopping';
  const wasLive = previous !== null && previous.status !== 'offline' && previous.status !== 'off';

  return {
    ...base,
    status: state.status,
    step,
    ...stepTimes(previous, state, step),
    now: state.observedAt,
    gameVersion: gameVersionOf(state.game),
    newVersion: null,
    modDownloads: 0,
    startedAt: state.onlineSince,
    startedApprox: state.onlineSinceApprox,
    stoppedAt: state.status === 'off' ? state.statusSince : null,
    // Why it stopped comes from the automatic shutdown (E13-07), which the page joins in.
    stopReason: null,
    lastOnAt: state.status === 'on' ? state.observedAt : base.lastOnAt,
    externalStart: state.externalStart,
    failure: state.status === 'failed' ? { at: state.statusSince, step } : null,
    unresponsiveSince: state.status === 'problem' ? state.statusSince : null,
    lastResponseAt:
      state.status === 'offline'
        ? (previous?.lastResponseAt ?? state.observedAt)
        : state.observedAt,
    restarting: state.operation?.kind === 'restart',
    operation: state.operation,
    simulated: state.simulated,
    writes: state.writes,
    players: live || wasLive ? playersOf(players, base.players, state.observedAt) : [],
    playersConfirmed: players === null ? base.playersConfirmed : players.certainty === 'known',
    backup: { running: state.backup.running, failure: null },
    // Pending changes have no source yet (E7-08): an empty list, and not the sample's.
    pending: previous?.pending ?? [],
  };
}

// The `players` event and the first read: only the list changes.
export function withPlayers(snapshot: DashboardSnapshot, list: OnlinePlayers): DashboardSnapshot {
  return {
    ...snapshot,
    players: playersOf(list, snapshot.players, snapshot.now),
    playersConfirmed: list.certainty === 'known',
  };
}

// `server.progress` carries the step again: the stepper moves without waiting for the next state.
export function withStep(snapshot: DashboardSnapshot, step: StartStep): DashboardSnapshot {
  if (snapshot.step === step || !isLoading(snapshot.status)) return snapshot;
  const startedAt = snapshot.stepStartedAt;
  const took = startedAt === null ? 0 : Date.now() - Date.parse(startedAt);
  return {
    ...snapshot,
    step,
    stepDurations: { ...snapshot.stepDurations, [snapshot.step]: Math.max(0, took) },
    stepStartedAt: new Date().toISOString(),
  };
}
