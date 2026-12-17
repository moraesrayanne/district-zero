import { type SettingValue } from '@dz/shared';
import { type ChangesService, type SandboxOverview } from '../changes';

// What the world asks of the outside: it only reads. The adapter of the files (platform/files)
// reads the SandboxVars.lua; the module never writes it (the changes do, in their own cycle).
export interface WorldFiles {
  // INI_UNREADABLE when the file is missing, is not a regular file or is not valid UTF-8.
  readConfigFile(name: 'sandboxVars'): Promise<{ text: string; sha256: string }>;
}

// The changes of the options, read only: the pending ones and the last applied one of each key.
export interface ChangesOverview {
  sandboxOverview(): Promise<SandboxOverview>;
}

// What saving asks of the changes: the request of many options, all or none, that writes now with
// the server off and stays pending in any other state.
export interface WorldChanges extends ChangesOverview {
  submitMany: ChangesService['submitMany'];
}

// The rules of the options that depend on the key and not on the file (E12-13): which ones are
// read only and which ones set another one.
export interface WorldRules {
  readOnlyOf(key: string): { reason: string } | undefined;
  // This option sets another one: the key of the other and, for each value of this one (as
  // text), the value the other gets.
  drivesOf(key: string): { key: string; values: Record<string, number> } | undefined;
  // The same relation seen from the other option; `exceptValue` is the value of the driver at
  // which this option is not set for the person.
  drivenByOf(key: string): { key: string; exceptValue: SettingValue } | undefined;
}

// The Workshop IDs of the mods that are installed, for the groups of "Mods" whose section the game
// has not written yet. It never fails the screen: without the answer the list is empty.
export interface InstalledMods {
  workshopIds(): Promise<readonly string[]>;
}

export const NO_RULES: WorldRules = {
  readOnlyOf: () => undefined,
  drivesOf: () => undefined,
  drivenByOf: () => undefined,
};
