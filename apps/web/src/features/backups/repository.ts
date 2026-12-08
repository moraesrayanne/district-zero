import { createMockBackupsRepository } from './mock/repository';
import type { BackupsOverview } from './types';

// What the Backups screen needs from the server. The sample data and, later, the backups API
// (E12) both implement it, so connecting the real one changes this file and nothing on the screen.
export interface BackupsRepository {
  getOverview(): Promise<BackupsOverview>;
}

let shared: BackupsRepository | undefined;

// One repository for the whole screen, so the sample server keeps its state between visits.
export function getBackupsRepository(): BackupsRepository {
  shared ??= createMockBackupsRepository();
  return shared;
}
