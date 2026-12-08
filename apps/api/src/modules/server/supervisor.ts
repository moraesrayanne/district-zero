import {
  type SelfCheckResult,
  type ServerState,
  type ServerStatus,
  type StartStep,
} from '@dz/shared';
import { LOGS_TAIL_MAX, type LogLine } from '@dz/shared/controller';
import { readLine, type LogMarker } from '../../core/log-markers';
import {
  createInitialState,
  nextState,
  toPublic,
  type InternalState,
  type ServerEvent,
} from '../../core/server-state';
import { type WriteGuard } from '../../core/write-guard';
import { type Clock } from '../../platform/clock';
import { type EventBus } from '../../platform/events';
import { type Logger } from '../../platform/logger';
import { type ActivityService } from '../activity';
import { noGameVersion, type GameVersionSource } from './game-version';
import { type GameRun } from './players/ports';
import { type BackupStatusPort, type ControllerPort, type OperationPort } from './ports';
import { type ObservationsRepository, type SavedObservation } from './repository';

export const POLL_INTERVAL_MS = 2_000;
// Three failed reads in a row, about 6 s, before the panel is told it has no information.
export const UNREACHABLE_AFTER_FAILURES = 3;
// Lines of the mods can still come right after SERVER STARTED.
export const FOLLOW_AFTER_ON_MS = 2 * 60_000;
export const LINE_BUFFER_SIZE = 500;
export const PROGRESS_INTERVAL_MS = 1_000;
export const REOPEN_BACKOFF_MS = { first: 1_000, max: 15_000 } as const;

const SEEDED_STEPS: Partial<Record<ServerStatus, StartStep>> = {
  starting: 'init',
  updating: 'update',
  on: 'ready',
};

// What a status says about the container when the API starts again: it only matters whether it
// was running.
const RUNNING_STATUSES: readonly ServerStatus[] = ['on', 'starting', 'updating', 'stopping'];
const FOLLOWED_STATUSES: readonly ServerStatus[] = ['starting', 'updating', 'failed', 'stopping'];

// What other tasks push into the state: the executor (E5-06) and the time limit (E5-08).
export type SupervisorEvent = Extract<
  ServerEvent,
  { type: 'operation.started' | 'operation.step' | 'operation.finished' | 'start.timed_out' }
>;

// Calls the task every `ms` until the returned function is called. A port so tests drive the
// polling by hand.
export type Repeater = (task: () => Promise<void>, ms: number) => () => void;

const repeatWithTimer: Repeater = (task, ms) => {
  const timer = setInterval(() => void task(), ms);
  timer.unref();
  return () => {
    clearInterval(timer);
  };
};

export interface SupervisorDeps {
  controller: Pick<ControllerPort, 'getState' | 'logs'>;
  clock: Clock;
  events: Pick<EventBus, 'publish'>;
  activity: Pick<ActivityService, 'record'>;
  observations: ObservationsRepository;
  operations: OperationPort;
  backup: BackupStatusPort;
  writeGuard: Pick<WriteGuard, 'status'>;
  logger: Pick<Logger, 'warn' | 'error'>;
  simulated: boolean;
  // The version of the game on the disk; without it the state says it does not know.
  gameVersion?: GameVersionSource;
  repeat?: Repeater;
}

export interface Supervisor {
  // Reads what the last run saved, then polls until stop(). Call it after the migrations.
  start(): Promise<void>;
  stop(): void;
  // One polling cycle. start() repeats it; tests call it by hand.
  tick(): Promise<void>;
  state(): ServerState;
  // How the executor and the time limit tell the supervisor what they did.
  dispatch(event: SupervisorEvent): void;
  // Every marker read from the game log, in order, without opening a second log stream.
  onMarker(listener: (marker: LogMarker) => void): () => void;
  // What the players service needs to know about the container: whether it runs and since when.
  gameRun(): GameRun;
  // The last lines of the current startup. Memory only: they can hold player names and IPs.
  recentLines(): readonly string[];
}

interface OpenStream {
  generation: number;
  iterator: AsyncIterator<LogLine>;
}

export function createSupervisor(deps: SupervisorDeps): Supervisor {
  const { controller, clock, events, activity, observations, operations, backup, logger } = deps;
  const repeat = deps.repeat ?? repeatWithTimer;
  const gameVersion = deps.gameVersion ?? noGameVersion;

  let state = createInitialState(clock.now(), deps.simulated);
  let stopPolling: (() => void) | null = null;
  let polling = false;
  let failures = 0;

  let publishedKey = '';
  let publishedPercent: number | null = null;
  let progressPublishedAt = 0;

  let stream: OpenStream | null = null;
  let streamGeneration = 0;
  let reopenAtMs = 0;
  let backoffMs: number = REOPEN_BACKOFF_MS.first;
  let followUntilMs = 0;
  let lastLineAtMs: number | null = null;
  let seenAtLastMs = new Set<string>();
  let lines: string[] = [];

  let writesKey = '';
  let backupKey = '';
  let saving: Promise<void> = Promise.resolve();
  const markerListeners = new Set<(marker: LogMarker) => void>();

  const nowMs = () => clock.now().getTime();

  function recordActivity(action: Parameters<ActivityService['record']>[0]['action']) {
    activity.record({ actor: 'system', action }).catch((error: unknown) => {
      logger.error({ err: error, action }, 'could not record the activity of the server');
    });
  }

  function recordWhatHappened(before: InternalState, after: InternalState) {
    const incident = after.incident;
    if (incident !== null && incident !== before.incident) {
      recordActivity(
        incident.kind === 'unexpected_stop'
          ? 'server.unexpected_stop'
          : 'server.unexpected_restart',
      );
    }
    if (after.externalStart && !before.externalStart) recordActivity('server.external_start');
  }

  // The public state without the instants and the percent: those change on every event and have
  // their own, slower way out (`server.progress`).
  function keyOf(publicState: ServerState): string {
    const progress = publicState.progress === null ? null : { running: true };
    return JSON.stringify({ ...publicState, observedAt: null, progress });
  }

  function publishProgress(publicState: ServerState) {
    if (publicState.progress === null || publicState.step === null) {
      publishedPercent = null;
      return;
    }
    const { percent } = publicState.progress;
    if (percent === publishedPercent) return;
    if (nowMs() - progressPublishedAt < PROGRESS_INTERVAL_MS) return;
    events.publish({ type: 'server.progress', data: { step: publicState.step, percent } });
    publishedPercent = percent;
    progressPublishedAt = nowMs();
  }

  function publish() {
    const publicState = toPublic(state);
    const key = keyOf(publicState);
    if (key === publishedKey) {
      publishProgress(publicState);
      return;
    }
    publishedKey = key;
    events.publish({ type: 'server.state', data: publicState });
    // The whole state already carries the percent.
    publishedPercent = publicState.progress?.percent ?? null;
    progressPublishedAt = nowMs();
  }

  function persist(before: InternalState, after: InternalState) {
    const container = after.container;
    if (container === null) return;
    const status = after.status === 'offline' ? after.resume : after.status;
    const previous = before.container;
    const beforeStatus = before.status === 'offline' ? before.resume : before.status;
    const same =
      previous !== null &&
      previous.startedAt === container.startedAt &&
      previous.restartCount === container.restartCount &&
      beforeStatus === status &&
      before.onlineSince === after.onlineSince &&
      before.onlineSinceApprox === after.onlineSinceApprox &&
      before.game === after.game;
    if (same) return;

    const observation = {
      startedAt: container.startedAt === null ? null : new Date(container.startedAt),
      restartCount: container.restartCount,
      lastStatus: status,
      updatedAt: clock.now(),
      onlineSince: after.onlineSince === null ? null : new Date(after.onlineSince),
      onlineSinceApprox: after.onlineSinceApprox,
      game:
        after.game === null
          ? null
          : {
              buildId: after.game.buildId,
              branch: after.game.branch,
              updatedAt: new Date(after.game.updatedAt),
            },
    };
    saving = saving
      .then(() => observations.save(observation))
      .catch((error: unknown) => {
        logger.warn({ err: error }, 'could not save the observation of the server');
      });
  }

  function resetLogSession() {
    closeStream();
    lines = [];
    lastLineAtMs = null;
    seenAtLastMs = new Set();
    backoffMs = REOPEN_BACKOFF_MS.first;
    reopenAtMs = 0;
    followUntilMs = 0;
  }

  // SteamCMD may have replaced the appmanifest while the server updated or loaded, and it is
  // there to be read when the server is off. No file watching: it is not reliable on a bind mount.
  function changedTheGameFiles(before: ServerStatus, after: ServerStatus): boolean {
    if (before === after || after === 'offline') return false;
    const loading = (status: ServerStatus) => status === 'updating' || status === 'starting';
    return after === 'off' || (loading(before) && !loading(after));
  }

  async function refreshGame() {
    try {
      const game = await gameVersion.read();
      if (game !== null) apply({ type: 'game.changed', game });
    } catch (error) {
      logger.warn({ err: error }, 'could not read the version of the game');
    }
  }

  function apply(event: ServerEvent) {
    const before = state;
    const after = nextState(before, event, clock.now());
    if (after === before) return;
    state = after;

    if (before.container?.startedAt !== after.container?.startedAt) resetLogSession();
    if (after.status === 'on' && before.status !== 'on')
      followUntilMs = nowMs() + FOLLOW_AFTER_ON_MS;
    recordWhatHappened(before, after);
    persist(before, after);
    publish();
    if (changedTheGameFiles(before.status, after.status)) void refreshGame();
  }

  function notifyMarker(marker: LogMarker) {
    for (const listener of markerListeners) {
      try {
        listener(marker);
      } catch (error) {
        logger.error({ err: error }, 'a listener of the log markers failed');
      }
    }
  }

  function handleLine(line: LogLine) {
    const atMs = Date.parse(line.at);
    const key = `${line.stream}\n${line.text}`;
    if (atMs === lastLineAtMs) {
      // A stream reopened from the last instant sends that instant again.
      if (seenAtLastMs.has(key)) return;
    } else if (lastLineAtMs !== null && atMs < lastLineAtMs) {
      return;
    } else {
      lastLineAtMs = atMs;
      seenAtLastMs = new Set();
    }
    seenAtLastMs.add(key);
    backoffMs = REOPEN_BACKOFF_MS.first;

    lines.push(line.text);
    if (lines.length > LINE_BUFFER_SIZE) lines = lines.slice(-LINE_BUFFER_SIZE);

    const marker = readLine(line.text, line.stream);
    if (marker === null) return;
    notifyMarker(marker);
    apply({ type: 'log.marker', marker, at: line.at });
  }

  function scheduleReopen() {
    reopenAtMs = nowMs() + backoffMs;
    backoffMs = Math.min(backoffMs * 2, REOPEN_BACKOFF_MS.max);
  }

  async function consume(generation: number, iterator: AsyncIterator<LogLine>) {
    try {
      for (;;) {
        const result = await iterator.next();
        if (result.done === true || generation !== streamGeneration) break;
        handleLine(result.value);
      }
    } catch (error) {
      // The text of the error is the controller's, never a log line.
      if (generation === streamGeneration)
        logger.warn({ err: error }, 'the game log stream failed');
    }
    if (generation !== streamGeneration) return;
    stream = null;
    scheduleReopen();
  }

  function openStream(startedAt: string | null) {
    streamGeneration += 1;
    const generation = streamGeneration;
    const since = lastLineAtMs === null ? startedAt : new Date(lastLineAtMs).toISOString();
    const query = { tail: LOGS_TAIL_MAX, follow: true, ...(since === null ? {} : { since }) };
    const iterator = controller.logs(query)[Symbol.asyncIterator]();
    stream = { generation, iterator };
    void consume(generation, iterator);
  }

  function closeStream() {
    streamGeneration += 1;
    const open = stream;
    stream = null;
    if (open === null) return;
    void Promise.resolve(open.iterator.return?.()).catch(() => undefined);
  }

  function manageLogStream() {
    const container = state.container;
    const followed =
      FOLLOWED_STATUSES.includes(state.status) ||
      (state.status === 'on' && nowMs() < followUntilMs);
    const wanted = container?.running === true && followed;
    if (!wanted) {
      if (stream !== null) closeStream();
      return;
    }
    if (stream !== null || nowMs() < reopenAtMs) return;
    openStream(container.startedAt);
  }

  async function observeContainer() {
    try {
      const container = await controller.getState();
      failures = 0;
      apply({
        type: 'container.observed',
        running: container.running,
        startedAt: container.startedAt,
        restartCount: container.restartCount,
        exitCode: container.exitCode,
      });
    } catch (error) {
      failures += 1;
      if (failures === 1) logger.warn({ err: error }, 'could not read the state of the container');
      if (failures >= UNREACHABLE_AFTER_FAILURES) apply({ type: 'controller.unreachable' });
    }
  }

  async function observeBackup() {
    try {
      const status = await backup.status();
      const running = status.held && status.owner === 'backup';
      const since = status.held && running ? status.since.toISOString() : null;
      const key = `${running}|${since}`;
      if (key === backupKey) return;
      backupKey = key;
      apply({ type: 'backup.changed', running, since });
    } catch (error) {
      logger.warn({ err: error }, 'could not read the state of the backup lock');
    }
  }

  function observeWrites() {
    const result: SelfCheckResult = deps.writeGuard.status();
    const key = JSON.stringify(result);
    if (key === writesKey) return;
    writesKey = key;
    apply({ type: 'writes.checked', result });
  }

  async function tick() {
    // A new reading only starts when the last one ended, so a slow controller piles up nothing.
    if (polling) return;
    polling = true;
    try {
      await observeContainer();
      await observeBackup();
      observeWrites();
      manageLogStream();
      publish();
    } finally {
      polling = false;
    }
  }

  // The state the last run saved, so that a restart of the API is not taken for something that
  // happened to the container.
  async function seedFromLastRun() {
    let saved;
    try {
      saved = await observations.load();
    } catch (error) {
      logger.warn({ err: error }, 'could not read the last observation of the server');
      return;
    }
    if (saved === null) return;
    const resume = saved.lastStatus === 'offline' ? 'off' : saved.lastStatus;
    state = {
      ...state,
      resume,
      step: SEEDED_STEPS[resume] ?? null,
      container: {
        running: RUNNING_STATUSES.includes(saved.lastStatus),
        startedAt: saved.startedAt?.toISOString() ?? null,
        restartCount: saved.restartCount,
      },
      game:
        saved.game === null
          ? null
          : {
              buildId: saved.game.buildId,
              branch: saved.game.branch,
              updatedAt: saved.game.updatedAt.toISOString(),
            },
      ...savedOnlineSince(saved, resume),
    };
  }

  // Kept while the container is the same. A run that was on when the API stopped and has no moment
  // saved (the one before this was kept) is dated by the start of the container, and it says so.
  function savedOnlineSince(
    saved: SavedObservation,
    resume: ServerStatus,
  ): Pick<InternalState, 'onlineSince' | 'onlineSinceApprox'> {
    if (resume !== 'on') return { onlineSince: null, onlineSinceApprox: false };
    if (saved.onlineSince !== null) {
      return {
        onlineSince: saved.onlineSince.toISOString(),
        onlineSinceApprox: saved.onlineSinceApprox,
      };
    }
    if (saved.startedAt === null) return { onlineSince: null, onlineSinceApprox: false };
    return { onlineSince: saved.startedAt.toISOString(), onlineSinceApprox: true };
  }

  return {
    async start() {
      if (stopPolling !== null) return;
      await seedFromLastRun();
      await refreshGame();
      const running = operations.currentOperation();
      if (running !== null) {
        // What the last run saw may be older than the operation's last step (the container was
        // started in the meantime): the first reading starts afresh, and an operation never takes
        // that for a restart of the container.
        state = { ...state, container: null };
        apply({
          type: 'operation.started',
          id: running.id,
          kind: running.kind,
          step: running.step,
          requestedBy: running.requestedBy,
          adopted: true,
        });
      }
      await tick();
      stopPolling = repeat(tick, POLL_INTERVAL_MS);
    },
    stop() {
      stopPolling?.();
      stopPolling = null;
      closeStream();
    },
    tick,
    state: () => toPublic(state),
    dispatch: apply,
    onMarker(listener) {
      markerListeners.add(listener);
      return () => {
        markerListeners.delete(listener);
      };
    },
    gameRun() {
      const container = state.container;
      if (state.status === 'offline' || container === null) return { kind: 'unknown' };
      if (!container.running) return { kind: 'stopped' };
      if (container.startedAt === null) return { kind: 'unknown' };
      return {
        kind: 'running',
        startedAt: new Date(container.startedAt),
        loading: state.status === 'starting' || state.status === 'updating',
      };
    },
    recentLines: () => [...lines],
  };
}
