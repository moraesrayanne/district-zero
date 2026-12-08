// The shape of what the Mods screen shows. It lives here until the mods API (E7) exists; then it
// moves to @dz/shared as a Zod schema and the sample repository keeps returning it.

export type ModLoadStatus = 'pending' | 'loaded' | 'failed';

export type WorkshopSort = 'hot' | 'subscribers' | 'recent' | 'updated';

export interface ModDependency {
  name: string;
  modId: string;
  // The dependency is already installed: the dialog only says so.
  installed: boolean;
}

// What the Steam Workshop knows about a mod.
export interface WorkshopMod {
  workshopId: string;
  name: string;
  // Two letters standing in for the preview image.
  abbr: string;
  // Already formatted ("61,4 mil"): the Workshop gives rounded numbers.
  subscribers: string;
  updated: string;
  description: string;
  modIds: string[];
  dependency?: ModDependency;
}

export interface InstalledMod {
  workshopId: string;
  name: string;
  abbr: string;
  modIds: string[];
  status: ModLoadStatus;
  note?: string;
  // The map the mod brings, when the current world uses it: the mod cannot be removed.
  mapInUse?: string;
  // The installed mods that need this one.
  dependents?: string[];
}

export interface WorkshopQuery {
  text: string;
  sort: WorkshopSort;
  page: number;
  perPage: number;
}

export interface WorkshopResults {
  items: WorkshopMod[];
  total: number;
}

export interface ModsOverview {
  installed: InstalledMod[];
  // One sentence per change waiting for the next start ("Você instalou X.").
  pending: string[];
}

export interface InstallRequest {
  workshopId: string;
  modIds: string[];
  withDependency: boolean;
}

export interface RemoveRequest {
  workshopId: string;
  // Removing a mod asks for the password again.
  password: string;
}
