import { type Db } from '../../platform/db';
import { createActivityRepository } from './repository';
import { createActivityService, type ActivityService, type ActivityServiceDeps } from './service';

export type { ActivityService, RecordActivityInput } from './service';

// The only thing other modules and the composition root know about the activity module.
export function createActivity(
  db: Db,
  deps: Omit<ActivityServiceDeps, 'repository'>,
): ActivityService {
  return createActivityService({ ...deps, repository: createActivityRepository(db) });
}
