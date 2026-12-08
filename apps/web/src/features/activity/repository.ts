import { createMockActivityRepository } from './mock/repository';
import type { ActivityFilter, ActivityView } from './types';

// What the Atividade screen needs from the server. The sample data and, later, the activity API
// (E10) both implement it, so connecting the real one changes this file and nothing on the screen.
export interface ActivityRepository {
  list(filter: ActivityFilter): Promise<ActivityView>;
}

let shared: ActivityRepository | undefined;

// One repository for the whole screen, so the sample server keeps its state between visits.
export function getActivityRepository(): ActivityRepository {
  shared ??= createMockActivityRepository();
  return shared;
}
