import { type LogMarker } from '../../core/log-markers';
import {
  type ActivityDetails,
  type Author,
  type ChangeIntent,
  type ModInstallIntent,
  type PendingChange,
  type SubmitResult,
  type ModStatus,
  type RequiredItem,
  type WorkshopItemSummary,
  type WorkshopSearchQuery,
  type WorkshopSearchResult,
} from '@dz/shared';

// What the adapter reads about one item before the description is interpreted.
export interface WorkshopItemSource extends WorkshopItemSummary {
  // The text of the page, as the author wrote it (BBCode included).
  description: string;
  requiredItems: RequiredItem[];
  appMatches: boolean;
}

// The only way the API reaches the Workshop of the Steam: the real adapter, the one that answers
// from recorded files and the tests implement it. The JSON of the Steam never goes past it.
export interface SteamWorkshop {
  search(query: WorkshopSearchQuery): Promise<WorkshopSearchResult>;
  // WORKSHOP_ITEM_NOT_FOUND (with the reason) for an item that is gone, private, a collection or of
  // another game; STEAM_UNAVAILABLE when the Steam does not answer properly.
  details(workshopId: string): Promise<WorkshopItemSource>;
}

// One folder of `mods/` inside a downloaded item.
export interface WorkshopModFolder {
  folder: string;
  // The text of the mod.info that applies to the folder (the highest version folder that has one,
  // then the folder itself, then `common`); null when there is none. A file over the limit comes
  // cut a byte past it, so the reader refuses it.
  modInfo: string | null;
  // The folders of `media/maps/` of the mod.
  maps: string[];
}

// The folder of the Workshop of the game, read only (it is mounted read only, PRD §11.5). A link
// that leads out of the folder is ignored.
export interface WorkshopFiles {
  // null when the item has no folder yet (the server downloads it at the next start).
  readItem(workshopId: string): Promise<{ mods: WorkshopModFolder[] } | null>;
}

// The district.ini as text; the module reads only the three lines it needs from it. Throws AppError
// INI_UNREADABLE when the file cannot be read.
export interface ServerIni {
  read(): Promise<string>;
}

// What the changes know about mods, so the list shows the pending ones and finds the Mod IDs of an
// item that is not on the disk yet (the module does not read the tables of the changes: ADR-0002).
export interface ModChanges {
  // The changes that wait for the next cycle, with their authors.
  pending(): Promise<PendingChange[]>;
  // The last install intent of each item, whether it waits or was applied.
  installsOf(workshopIds: readonly string[]): Promise<Map<string, ModInstallIntent>>;
  // Writes now with the server off, or leaves the change pending (the service of the changes
  // decides, records the activity and refuses what cannot be done).
  submit(
    intent: ChangeIntent,
    actor: Author,
    ip: string | undefined,
    options: { replace?: boolean },
  ): Promise<SubmitResult>;
  // The server is off: a change is written in the same request.
  serverIsOff(): boolean;
}

// What the last starts said about each mod. The real one comes with the situation after the start
// (#96); until then nothing is known.
export interface ModLoadResults {
  statusOf(item: { workshopId: string; modIds: readonly string[] }): ModStatus;
}

export const unknownLoadResults: ModLoadResults = { statusOf: () => 'unchecked' };

// What the module needs from the supervisor to check a start: where the container is and which
// markers the log shows. Its own shape, so the module does not import the server one (ADR-0002).
export type GameRunView =
  | { kind: 'unknown' }
  | { kind: 'stopped' }
  | { kind: 'running'; startedAt: Date; loading: boolean; ready: boolean };

export interface StartupWatch {
  gameRun(): GameRunView;
  onMarker(listener: (marker: LogMarker) => void): () => void;
}

// What the removal asks of the backup module: the last backup with success and whether it is
// recent (the rule is the backup module's, not repeated here).
export interface ModBackup {
  hasRecentBackup(): Promise<{ recent: boolean; lastSuccessAt: Date | null }>;
}

// Where the removal is recorded for the Atividade (with the items that depended on the mod).
export interface ModActivity {
  record(input: {
    actor: number;
    action: 'mod.remove';
    details: ActivityDetails;
    ip?: string;
  }): Promise<void>;
}
