import { START_STEPS, type StartStep } from '@dz/shared';
import type { LogMarker } from '../log-markers';
import { NO_RESTART_STREAK } from './restart-loop';
import { change, enter } from './state';
import type { InternalState } from './types';

function rank(step: StartStep | null): number {
  if (step === null) return -1;
  return START_STEPS.indexOf(step);
}

// A download of the game or of a mod: from `starting` to `updating`, and nothing else.
function beginUpdate(state: InternalState, now: Date): InternalState {
  if (state.status !== 'starting') return state;
  return enter(state, 'updating', now);
}

function onProgress(state: InternalState, percent: number | undefined, now: Date): InternalState {
  const updating = beginUpdate(state, now);
  if (updating.status !== 'updating' || percent === undefined) return updating;
  if (updating.progress?.percent === percent) return updating;
  return change(updating, now, { progress: { percent } });
}

function onLoadStep(state: InternalState, step: StartStep, now: Date): InternalState {
  // The game only boots after the downloads: a load step means the update is over.
  if (state.status === 'updating') return enter(state, 'starting', now, { step: 'loadWorld' });
  if (state.status !== 'starting') return state;
  // The step never goes back.
  if (rank(step) <= rank(state.step)) return state;
  return change(state, now, { step });
}

export function onLogMarker(
  state: InternalState,
  marker: LogMarker,
  now: Date,
  at?: string,
): InternalState {
  switch (marker.kind) {
    case 'steam.update_started':
    case 'workshop.download_started':
      return beginUpdate(state, now);
    case 'steam.progress':
      return onProgress(state, marker.percent, now);
    case 'steam.update_finished':
      if (state.status !== 'updating') return state;
      return enter(state, 'starting', now, { step: 'loadWorld' });
    case 'load.step':
      return onLoadStep(state, marker.step, now);
    case 'server.started':
      // Also from `failed`: SERVER STARTED can come after the time limit.
      if (state.status === 'on') return state;
      if (state.status === 'starting' || state.status === 'updating' || state.status === 'failed') {
        const onlineSince = at === undefined ? {} : { onlineSince: at };
        return enter(state, 'on', now, { ...onlineSince, restartStreak: NO_RESTART_STREAK });
      }
      return state;
    default:
      return state;
  }
}
