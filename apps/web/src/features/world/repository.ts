import { createMockWorldRepository } from './mock/repository';
import type { SettingValue, WorldCatalog } from './types';

// What the Mundo screen needs from the server. The sample data and, later, the world API (E12)
// both implement it, so connecting the real one changes this file and nothing on the screen.
export interface WorldRepository {
  getCatalog(): Promise<WorldCatalog>;
  // Writes the changed options (key and new value) and answers with the catalog as it is now.
  save(changes: Record<string, SettingValue>): Promise<WorldCatalog>;
}

let shared: WorldRepository | undefined;

// One repository for the whole screen, so the sample server keeps its state between visits.
export function getWorldRepository(): WorldRepository {
  shared ??= createMockWorldRepository();
  return shared;
}
