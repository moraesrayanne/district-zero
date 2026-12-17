import { type OnlinePlayers, type PlayersUnknownReason } from '@dz/shared';
import { applyEvents, parseUserLog, type OnlineMap } from '../../../core/user-log';
import { type Clock } from '../../../platform/clock';
import { type EventBus } from '../../../platform/events';
import { type Logger } from '../../../platform/logger';
import {
  type GameRunInfo,
  type PresenceEvent,
  type PresenceSink,
  type UserLogSource,
} from './ports';

export const READ_INTERVAL_MS = 5_000;
// A known list that no reading confirmed for this long is not worth the name any more.
export const STALE_AFTER_MS = 15_000;
// The game may not have created the file yet right after the container started, and a game that
// did not say it is ready yet is not trusted to have no players for longer than this.
export const LOG_GRACE_MS = 2 * 60_000;

export type Repeater = (task: () => Promise<void>, ms: number) => () => void;

const repeatWithTimer: Repeater = (task, ms) => {
  const timer = setInterval(() => void task(), ms);
  timer.unref();
  return () => {
    clearInterval(timer);
  };
};

const collator = new Intl.Collator('pt-BR');

export interface PlayersServiceDeps {
  source: UserLogSource;
  run: GameRunInfo;
  clock: Clock;
  events: Pick<EventBus, 'publish'>;
  // Only counts and reasons: a name of a player never goes to the log.
  logger: Pick<Logger, 'warn'>;
  // Hears every join and leave of the run, for the history. Optional: without it nothing is kept.
  presence?: PresenceSink;
  repeat?: Repeater;
}

export interface PlayersService {
  // The first reading, then one every 5 s until stop().
  start(): Promise<void>;
  stop(): void;
  // The last reading, from memory.
  current(): OnlinePlayers;
  // Reads now. A call made while a reading is under way gets that reading.
  refresh(): Promise<OnlinePlayers>;
}

export function createPlayersService(deps: PlayersServiceDeps): PlayersService {
  const { source, run, clock, events, logger, presence } = deps;
  const repeat = deps.repeat ?? repeatWithTimer;

  let online: OnlineMap = new Map();
  // The start of the run the list belongs to; null while the container is stopped or unknown.
  let cycle: number | null = null;
  let emptySince: Date | null = null;
  let lastGoodMs = 0;
  let result: OnlinePlayers = {
    certainty: 'unknown',
    reason: 'SERVER_STATE_UNKNOWN',
    checkedAt: clock.now().toISOString(),
  };
  let publishedKey = '';
  let inFlight: Promise<OnlinePlayers> | null = null;
  let stopRepeating: (() => void) | null = null;
  // The visits left open by a stopped container were closed already; null while it runs.
  let closedWhileStopped = false;

  const nowMs = () => clock.now().getTime();

  function unknown(reason: PlayersUnknownReason): OnlinePlayers {
    return { certainty: 'unknown', reason, checkedAt: clock.now().toISOString() };
  }

  function known(): OnlinePlayers {
    lastGoodMs = nowMs();
    const players = [...online.values()]
      .map((entry) => ({ name: entry.name, since: entry.since.toISOString() }))
      .sort((a, b) => collator.compare(a.name, b.name));
    return {
      certainty: 'known',
      players,
      emptySince: emptySince?.toISOString() ?? null,
      checkedAt: clock.now().toISOString(),
    };
  }

  function startCycle(startedAt: Date) {
    online = new Map();
    emptySince = startedAt;
    cycle = startedAt.getTime();
    source.forget();
  }

  function stopCycle() {
    online = new Map();
    emptySince = null;
    cycle = null;
    source.forget();
  }

  // The events before the start of this run belong to a run that ended: whoever was connected
  // then and did not leave in the log (a crash) is not online now.
  function takeIn(text: string, startedAt: Date): PresenceEvent[] {
    const { events: parsed, ignored } = parseUserLog(text);
    if (ignored > 0) logger.warn({ ignored }, 'lines of the players log could not be read');
    const fresh: PresenceEvent[] = [];
    for (const event of parsed) {
      if (event.at.getTime() < startedAt.getTime()) continue;
      fresh.push({ kind: event.kind, name: event.name, at: event.at });
      const before = online.size;
      online = applyEvents(online, [event]);
      if (online.size > 0) emptySince = null;
      else if (before > 0) emptySince = event.at;
    }
    if (online.size === 0 && emptySince === null) emptySince = startedAt;
    return fresh;
  }

  // A failure here never touches the list of online players: the history is only a copy. The file
  // is read again from the start and the sink takes the same events twice without harm.
  async function keepHistory(work: (sink: PresenceSink) => Promise<void>): Promise<boolean> {
    if (!presence) return true;
    try {
      await work(presence);
      return true;
    } catch (error) {
      logger.warn({ err: error }, 'could not keep the history of the players');
      source.forget();
      return false;
    }
  }

  async function readLog(startedAt: Date, ready: boolean): Promise<'ok' | PlayersUnknownReason> {
    for (;;) {
      const read = await source.read();
      if (read.kind === 'missing') {
        // Nothing to keep: a file that is gone takes its events with it.
        online = new Map();
        emptySince = startedAt;
        // The game only creates the file when the first player joins after it is ready: with it
        // ready, no file means nobody is there. Without the marker of this run it stays doubtful.
        if (ready) return 'ok';
        return nowMs() - startedAt.getTime() > LOG_GRACE_MS ? 'LOG_NOT_FOUND' : 'ok';
      }
      if (read.kind === 'unreadable') return 'LOG_UNREADABLE';
      if (read.restarted) {
        online = new Map();
        emptySince = startedAt;
      }
      const fresh = takeIn(read.text, startedAt);
      await keepHistory(async (sink) => {
        for (const event of fresh) await sink.record(event);
      });
      if (!read.more) return 'ok';
    }
  }

  async function compute(): Promise<OnlinePlayers> {
    const game = run.current();
    if (game.kind === 'unknown') return unknown('SERVER_STATE_UNKNOWN');
    if (game.kind === 'stopped') {
      stopCycle();
      if (!closedWhileStopped) {
        closedWhileStopped = true;
        await keepHistory((sink) => sink.endOpenVisits(clock.now()));
      }
      return known();
    }
    closedWhileStopped = false;
    if (cycle !== game.startedAt.getTime()) {
      startCycle(game.startedAt);
      // A failure starts the run over on the next reading, which closes the old visits again.
      if (!(await keepHistory((sink) => sink.endOpenVisits(game.startedAt)))) cycle = null;
    }
    // Nobody gets in while the game loads, with or without a new file.
    if (game.loading) {
      online = new Map();
      emptySince = game.startedAt;
      return known();
    }
    const outcome = await readLog(game.startedAt, game.ready);
    if (outcome !== 'ok') return unknown(outcome);
    return known();
  }

  function withStaleness(value: OnlinePlayers): OnlinePlayers {
    if (value.certainty === 'unknown') return value;
    if (nowMs() - lastGoodMs <= STALE_AFTER_MS) return value;
    return unknown('STALE');
  }

  function keyOf(value: OnlinePlayers): string {
    return JSON.stringify({ ...value, checkedAt: null });
  }

  function settle(value: OnlinePlayers): OnlinePlayers {
    result = value;
    const key = keyOf(value);
    if (key !== publishedKey) {
      publishedKey = key;
      events.publish({ type: 'players', data: value });
    }
    return value;
  }

  async function read(): Promise<OnlinePlayers> {
    try {
      return settle(await compute());
    } catch (error) {
      // Not a reason to forget the list: it is only doubted once nothing has worked for a while.
      logger.warn({ err: error }, 'could not read the players');
      source.forget();
      return settle(withStaleness(result));
    }
  }

  async function tick() {
    await refresh();
  }

  function refresh(): Promise<OnlinePlayers> {
    if (inFlight !== null) return inFlight;
    const reading = read().finally(() => {
      inFlight = null;
    });
    inFlight = reading;
    return reading;
  }

  return {
    async start() {
      if (stopRepeating !== null) return;
      await refresh();
      stopRepeating = repeat(tick, READ_INTERVAL_MS);
    },
    stop() {
      stopRepeating?.();
      stopRepeating = null;
    },
    current: () => withStaleness(result),
    refresh,
  };
}
