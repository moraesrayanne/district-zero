import { type Author } from '@dz/shared';
import { type DzEvent } from '@dz/shared/events';
import { type Clock } from '../../platform/clock';
import { type Db } from '../../platform/db';
import { EventBus } from '../../platform/events';
import { createCapturedLogger } from '../../platform/logger';
import { createActivity } from '../activity';
import { type BackupStatus } from '../backup';
import { createAlertAcksRepository } from './repository';
import { createAlertsService } from './service';

export const RUN_START = new Date('2026-12-09T06:00:00.000Z');

export const failedStatus = (startedAt = RUN_START): BackupStatus => ({
  state: 'failed',
  reason: 'restic_failed',
  lastRun: { startedAt, finishedAt: null, status: 'failure', reason: 'restic_failed' },
  lastSuccessAt: new Date('2026-12-08T06:05:00.000Z'),
  occurrenceKey: `run:${startedAt.toISOString()}`,
});

export const okStatus = (): BackupStatus => ({
  state: 'ok',
  reason: null,
  lastRun: null,
  lastSuccessAt: new Date('2026-12-09T06:05:00.000Z'),
  occurrenceKey: null,
});

// The sources of the alerts as a test moves them, with the real repository, activity and bus.
export function createAlertsFixture(db: Db, clock: Clock) {
  const state: {
    backup: BackupStatus;
    pending: { author: Author }[];
    externalStart: boolean;
    backupFails: boolean;
  } = { backup: okStatus(), pending: [], externalStart: false, backupFails: false };
  const listeners = new Set<(status: BackupStatus) => void>();
  const events = new EventBus();
  const published: DzEvent[] = [];
  events.subscribe((event) => {
    if (event.type === 'alerts') published.push(event);
  });
  const { logger, lines } = createCapturedLogger({ env: 'test', logLevel: 'debug' });
  const alerts = createAlertsService({
    backup: {
      getStatus: () =>
        state.backupFails ? Promise.reject(new Error('disk')) : Promise.resolve(state.backup),
      onChange: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    changes: { list: () => Promise.resolve(state.pending) },
    server: { externalStart: () => state.externalStart },
    acks: createAlertAcksRepository(db),
    activity: createActivity(db, { clock, events, logger }),
    events,
    clock,
    logger,
  });

  return {
    state,
    alerts,
    events,
    published,
    lines,
    // The backup service tells that its status changed.
    backupChanged() {
      for (const listener of listeners) listener(state.backup);
    },
  };
}
