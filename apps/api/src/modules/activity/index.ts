import { type Db } from '../../platform/db';
import {
  createIpRetention as buildIpRetention,
  type IpRetention,
  type IpRetentionDeps,
} from './ip-retention';
import { createActivityRepository } from './repository';
import { createActivityService, type ActivityService, type ActivityServiceDeps } from './service';
import {
  createActivityTimeline,
  type ActivityTimeline,
  type ActivityTimelineDeps,
} from './timeline';

export { createActivityRoutes } from './routes';
export type { IpRetention } from './ip-retention';
export type { ActivityService, RecordActivityInput } from './service';
export type { ActivityTimeline } from './timeline';

// The only thing other modules and the composition root know about the activity module.
export function createActivity(
  db: Db,
  deps: Omit<ActivityServiceDeps, 'repository'>,
): ActivityService {
  return createActivityService({ ...deps, repository: createActivityRepository(db) });
}

// The reading side. Apart from `createActivity` because it needs the names of the users, and the
// users module records activities: the two cannot be built from each other.
export function createTimeline(
  db: Db,
  deps: Omit<ActivityTimelineDeps, 'repository'>,
): ActivityTimeline {
  return createActivityTimeline({ ...deps, repository: createActivityRepository(db) });
}

// Wipes the IPs that are older than the promise, on start and every 6 hours.
export function createIpRetention(db: Db, deps: Omit<IpRetentionDeps, 'repository'>): IpRetention {
  return buildIpRetention({ ...deps, repository: createActivityRepository(db) });
}
