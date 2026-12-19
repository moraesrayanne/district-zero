import { type InternalState } from '../../core/server-state';
import { type GameRun } from './players/ports';

// The container as the players service needs it. `ready` is only true when the game said
// SERVER STARTED in this run: a state restored after a restart of the API, or worked out from the
// start of the container alone (`onlineSinceApprox`), did not see that line.
export function gameRunOf(state: InternalState): GameRun {
  const container = state.container;
  if (state.status === 'offline' || container === null) return { kind: 'unknown' };
  if (!container.running) return { kind: 'stopped' };
  if (container.startedAt === null) return { kind: 'unknown' };
  const startedAt = new Date(container.startedAt);
  const sawTheMarker =
    state.status === 'on' &&
    !state.onlineSinceApprox &&
    state.onlineSince !== null &&
    Date.parse(state.onlineSince) >= startedAt.getTime();
  return {
    kind: 'running',
    startedAt,
    loading: state.status === 'starting' || state.status === 'updating',
    ready: sawTheMarker,
  };
}
