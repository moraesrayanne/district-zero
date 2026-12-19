import { type DzEvent } from '@dz/shared/events';
import { readModLines } from '../../core/ini';
import { type LogMarker } from '../../core/log-markers';
import { type Clock } from '../../platform/clock';
import { type Logger } from '../../platform/logger';
import { type ModLoadRepository, type ModLoadStatus } from './load-repository';
import { type ModLoadResults, type ServerIni, type StartupWatch } from './ports';

// The result for each expected Mod ID. `complete` says the log was followed from the first line to
// SERVER STARTED: only then does a Mod ID that never showed up count as "did not load"; with a
// gap in the log a false alarm would scare for no reason.
export function judgeLoads({
  expected,
  loaded,
  complete,
}: {
  expected: readonly string[];
  loaded: ReadonlySet<string>;
  complete: boolean;
}): { modId: string; status: ModLoadStatus }[] {
  const seen = new Set<string>();
  const result: { modId: string; status: ModLoadStatus }[] = [];
  for (const modId of expected) {
    if (seen.has(modId)) continue;
    seen.add(modId);
    const status = loaded.has(modId) ? 'loaded' : complete ? 'not_loaded' : 'unchecked';
    result.push({ modId, status });
  }
  return result;
}

// What the situation of one item is, from the situation of its Mod IDs: one that did not load is
// enough for the item; "loaded" needs all of them; anything else is not known.
export function statusOfItem(
  modIds: readonly string[],
  known: ReadonlyMap<string, ModLoadStatus>,
): 'loaded' | 'not_loaded' | 'unchecked' {
  const statuses = modIds.map((modId) => known.get(modId) ?? 'unchecked');
  if (statuses.includes('not_loaded')) return 'not_loaded';
  if (statuses.length > 0 && statuses.every((status) => status === 'loaded')) return 'loaded';
  return 'unchecked';
}

interface Run {
  key: number;
  startedAt: Date;
  complete: boolean;
  loaded: Set<string>;
  // Already checked, or one that is not to be checked (seen only after it was ready).
  done: boolean;
}

export interface ModLoadChecksDeps {
  watch: StartupWatch;
  events: {
    subscribe(listener: (event: DzEvent) => void): () => void;
    publish(event: DzEvent): void;
  };
  ini: ServerIni;
  // The Mod IDs of the installs applied from `since` on.
  changes: { installedModIdsSince(since: Date): Promise<string[]> };
  repository: ModLoadRepository;
  activity: {
    record(input: {
      actor: 'system';
      action: 'mod.load_failed';
      details: { modIds: string[] };
    }): Promise<void>;
  };
  clock: Clock;
  logger: Pick<Logger, 'warn' | 'error'>;
}

export interface ModLoadChecks {
  // What the pages read (synchronous: the results are kept in memory and in the database).
  results: ModLoadResults;
  // Reads what the last start saved and begins to watch the starts.
  start(): Promise<void>;
  stop(): void;
  // Resolves when the check that is running is over.
  idle(): Promise<void>;
}

// After each start the dashboard watched from the beginning, compares the active Mod IDs of the file
// with the ones the log said it loaded, saves it and says it on the stream. A start that the API did
// not see from the first line (it restarted in the middle) is saved as "not known".
export function createModLoadChecks(deps: ModLoadChecksDeps): ModLoadChecks {
  const { watch, events, ini, changes, repository, activity, clock, logger } = deps;
  const known = new Map<string, ModLoadStatus>();
  let current: Run | null = null;
  // The run that was already going when the API began, and whether it was still loading.
  let inheritedKey: number | null = null;
  let inheritedLoading = false;
  let unsubscribe: (() => void)[] = [];
  let work: Promise<void> = Promise.resolve();

  function observe() {
    const run = watch.gameRun();
    if (run.kind === 'stopped') {
      current = null;
      return;
    }
    if (run.kind !== 'running') return;

    const key = run.startedAt.getTime();
    if (current?.key !== key) {
      const inherited = key === inheritedKey;
      current = {
        key,
        startedAt: run.startedAt,
        // Only a run that began while the API was watching has all its lines.
        complete: !inherited && run.loading,
        loaded: new Set(),
        // A run that was already ready when the API began keeps what was saved.
        done: inherited ? !inheritedLoading : !run.loading && !run.ready,
      };
    }
    if (run.ready && !current.done) {
      current.done = true;
      const finished = current;
      work = work
        .then(() => check(finished))
        .catch((error: unknown) => {
          logger.error({ err: error }, 'could not check which mods loaded');
        });
    }
  }

  function onMarker(marker: LogMarker) {
    if (marker.kind !== 'mod.loaded') return;
    observe();
    current?.loaded.add(marker.modId);
  }

  async function check(run: Run) {
    let expected: string[];
    try {
      expected = readModLines(await ini.read()).mods;
    } catch (error) {
      logger.warn({ err: error }, 'could not read the active mods to check them');
      return;
    }

    const checkedAt = clock.now();
    const checks = judgeLoads({ expected, loaded: run.loaded, complete: run.complete });
    const previous = await repository.load();
    const installed = await changes.installedModIdsSince(previous.checkedAt ?? new Date(0));
    const newlyFailed = checks
      .filter(({ modId, status }) => status === 'not_loaded' && installed.includes(modId))
      .map(({ modId }) => modId);

    await repository.replace({ runId: run.startedAt.toISOString(), checkedAt, checks });
    known.clear();
    for (const { modId, status } of checks) known.set(modId, status);

    events.publish({
      type: 'mods.status',
      data: { checkedAt: checkedAt.toISOString(), newlyFailed },
    });
    if (newlyFailed.length > 0) {
      await activity.record({
        actor: 'system',
        action: 'mod.load_failed',
        details: { modIds: newlyFailed },
      });
    }
  }

  return {
    results: {
      statusOf: ({ modIds }) => statusOfItem(modIds, known),
    },

    async start() {
      const saved = await repository.load();
      known.clear();
      for (const { modId, status } of saved.checks) known.set(modId, status);

      const run = watch.gameRun();
      if (run.kind === 'running') {
        inheritedKey = run.startedAt.getTime();
        inheritedLoading = run.loading;
      }
      unsubscribe = [
        watch.onMarker(onMarker),
        events.subscribe((event) => {
          if (event.type === 'server.state') observe();
        }),
      ];
      observe();
    },

    stop() {
      for (const off of unsubscribe) off();
      unsubscribe = [];
    },

    idle: () => work,
  };
}
