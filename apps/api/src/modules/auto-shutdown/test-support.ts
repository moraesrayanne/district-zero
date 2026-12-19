import { type DzEvent } from '@dz/shared/events';
import { type FakeClock } from '../../platform/clock';
import { type Db } from '../../platform/db';
import { EventBus } from '../../platform/events';
import { createCapturedLogger } from '../../platform/logger';
import { createActivity } from '../activity';
import { createSettingsRepository } from './repository';
import { createAutoShutdownSettings } from './settings-service';

// The service with the real repository and activity over a test database, and the events and log
// lines it produced.
export function createSettingsFixture(db: Db, clock: FakeClock) {
  const events = new EventBus();
  const published: DzEvent[] = [];
  events.subscribe((event) => {
    if (event.type === 'autoshutdown') published.push(event);
  });
  const { logger, lines, text } = createCapturedLogger({ env: 'test', logLevel: 'debug' });
  const activity = createActivity(db, { clock, events, logger });
  // A second service over the same database is "the API after a restart".
  const create = () =>
    createAutoShutdownSettings({
      repository: createSettingsRepository(db),
      events,
      activity,
      clock,
      logger,
    });
  return { autoShutdown: create(), create, events, published, lines, text, activity, logger };
}
