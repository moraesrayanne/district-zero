import { createMockModsRepository } from './mock/repository';
import type {
  InstallRequest,
  ModsOverview,
  RemoveRequest,
  WorkshopMod,
  WorkshopQuery,
  WorkshopResults,
} from './types';

// What the Mods screen needs from the server. The sample data and, later, the mods API (E7) both
// implement it, so connecting the real one changes this file and nothing on the screen.
export interface ModsRepository {
  searchWorkshop(query: WorkshopQuery): Promise<WorkshopResults>;
  // "Instalar por ID": the mod behind an ID the person pasted.
  findByWorkshopId(workshopId: string): Promise<WorkshopMod>;
  getOverview(): Promise<ModsOverview>;
  install(request: InstallRequest): Promise<void>;
  remove(request: RemoveRequest): Promise<void>;
  checkUpdates(): Promise<void>;
}

let shared: ModsRepository | undefined;

// One repository for the whole screen, so the sample server keeps its state between visits.
export function getModsRepository(): ModsRepository {
  shared ??= createMockModsRepository();
  return shared;
}
