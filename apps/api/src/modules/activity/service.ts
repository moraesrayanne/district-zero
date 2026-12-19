// What goes into `details`: ids, mod names, changed keys and reasons. Never a password, code,
// secret, token or game file content. The activity log is read by every user of the dashboard and
// the IP is kept for 90 days.
import { ActivityAction, ActivityDetails } from '@dz/shared';
import { type DzEvent } from '@dz/shared/events';
import { z } from 'zod';
import { type Clock } from '../../platform/clock';
import { type EventBus } from '../../platform/events';
import { type Logger } from '../../platform/logger';
import { type ActivityRepository } from './repository';

// An id of a user, or "system" for what the supervisor, the scheduler and the CLI do.
const RecordInput = z.object({
  actor: z.union([z.number().int().positive(), z.literal('system')]),
  action: ActivityAction,
  details: ActivityDetails.default({}),
  ip: z.string().min(1).max(45).optional(),
});

export type RecordActivityInput = z.input<typeof RecordInput>;

export interface ActivityService {
  // Call it after the action worked (or failed in a way that must be kept, like a wrong login).
  // A bad call throws, because it is a programming error. A failure to write is only logged: the
  // action is never undone because its record was lost.
  record(input: RecordActivityInput): Promise<void>;
}

export interface ActivityServiceDeps {
  repository: Pick<ActivityRepository, 'insert'>;
  clock: Clock;
  events: Pick<EventBus, 'publish'>;
  logger: Pick<Logger, 'error'>;
}

export function createActivityService({
  repository,
  clock,
  events,
  logger,
}: ActivityServiceDeps): ActivityService {
  return {
    async record(input) {
      const { actor, action, details, ip } = RecordInput.parse(input);
      if (actor === 'system' && ip !== undefined) {
        throw new Error('an activity of the system has no IP');
      }

      let id: number;
      try {
        id = await repository.insert({
          at: clock.now(),
          actorUserId: actor === 'system' ? null : actor,
          action,
          details,
          ip: ip ?? null,
        });
      } catch (error) {
        logger.error({ err: error, action }, 'could not record the activity');
        return;
      }

      const event: DzEvent = { type: 'activity', data: { id } };
      events.publish(event);
    },
  };
}
