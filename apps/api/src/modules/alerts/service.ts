import { type Alert } from '@dz/shared';
import { AppError } from '../../core/errors/app-error';
import { type Clock } from '../../platform/clock';
import { type EventBus } from '../../platform/events';
import { type Logger } from '../../platform/logger';
import { type ActivityService } from '../activity';
import { type BackupService } from '../backup';
import { type PendingChange } from '@dz/shared';
import { computeAlerts, type PendingSummary } from './compute';
import { type GameUpdateWatcher } from './game-update';
import { type AlertAcksRepository } from './repository';

export interface AlertsService {
  // The alerts that are on now, read again from the sources (a client that connects late gets the
  // list here; the stream only brings the changes).
  list(): Promise<Alert[]>;
  // Hides a failure of the backup for both people and records who did it. Marking again, by
  // anyone, changes nothing. NOT_FOUND for an id that is not an alert on; CONFLICT for an alert
  // that does not take it.
  acknowledge(alertId: string, userId: number, ip?: string): Promise<void>;
  // Calculates again and publishes `alerts` only if the list is not the one last published.
  refresh(): Promise<void>;
  start(): Promise<void>;
  stop(): void;
}

export interface AlertsServiceDeps {
  backup: Pick<BackupService, 'getStatus' | 'onChange'>;
  changes: { list(): Promise<Pick<PendingChange, 'author'>[]> };
  server: { externalStart(): boolean };
  gameUpdate: Pick<GameUpdateWatcher, 'current' | 'onChange'>;
  acks: AlertAcksRepository;
  activity: Pick<ActivityService, 'record'>;
  events: Pick<EventBus, 'publish' | 'subscribe'>;
  clock: Clock;
  logger: Pick<Logger, 'error'>;
}

export function createAlertsService(deps: AlertsServiceDeps): AlertsService {
  const { backup, changes, server, gameUpdate, acks, activity, events, clock, logger } = deps;
  let lastPublished: string | null = null;
  let running: Promise<void> | null = null;
  let again = false;
  let unsubscribes: (() => void)[] = [];

  // A source that fails does not take the others down: its alerts leave the list, and the error
  // goes to the log.
  async function readSource<T>(name: string, read: () => Promise<T> | T): Promise<T | null> {
    try {
      return await read();
    } catch (error) {
      logger.error({ err: error, source: name }, 'could not read a source of the alerts');
      return null;
    }
  }

  async function calculate(acknowledged: boolean): Promise<Alert[]> {
    const [status, pending, marked] = await Promise.all([
      readSource('backup', () => backup.getStatus()),
      readSource('changes', async (): Promise<PendingSummary> => {
        const list = await changes.list();
        return { count: list.length, authors: list.map(({ author }) => author) };
      }),
      acknowledged ? readSource('acks', () => acks.keys()) : Promise.resolve(new Set<string>()),
    ]);
    return computeAlerts({
      backup: status,
      changes: pending,
      externalStart: server.externalStart(),
      gameUpdate: await readSource('game update', () => gameUpdate.current()),
      // Without the marks the failure is shown again, rather than hidden by mistake.
      acks: marked ?? new Set(),
    });
  }

  async function cycle() {
    const alerts = await calculate(true);
    const signature = JSON.stringify(alerts);
    if (signature === lastPublished) return;
    lastPublished = signature;
    events.publish({ type: 'alerts', data: { alerts } });
  }

  function refresh() {
    // Signals that arrive during a calculation make one more run after it, not one each.
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        try {
          await cycle();
        } catch (error) {
          logger.error({ err: error }, 'could not calculate the alerts');
        }
      } while (again);
    })().finally(() => {
      running = null;
    });
    return running;
  }

  return {
    list: () => calculate(true),
    refresh,

    async acknowledge(alertId, userId, ip) {
      if (await acks.has(alertId)) return;
      const alert = (await calculate(false)).find(({ id }) => id === alertId);
      if (!alert) throw new AppError('NOT_FOUND', 'That alert is not on');
      if (alert.kind !== 'backup.failed') {
        throw new AppError('CONFLICT', 'This alert cannot be marked as seen');
      }
      const first = await acks.insert({ alertId, userId, ackedAt: clock.now() });
      if (!first) return;
      await activity.record({
        actor: userId,
        action: 'alert.acknowledged',
        details: { alertId, kind: alert.kind },
        ip,
      });
      await refresh();
    },

    async start() {
      unsubscribes = [
        backup.onChange(() => void refresh()),
        gameUpdate.onChange(() => void refresh()),
        events.subscribe((event) => {
          if (event.type === 'changes' || event.type === 'server.state') void refresh();
        }),
      ];
      await refresh();
    },

    stop() {
      for (const unsubscribe of unsubscribes) unsubscribe();
      unsubscribes = [];
    },
  };
}
