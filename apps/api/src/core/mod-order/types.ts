// The two intents that change the lists of the district.ini (the format of the pending changes,
// #85). Every id is compared exactly as written: the game is case sensitive.
export interface ModInstallIntent {
  kind: 'mod.install';
  workshopId: string;
  // The Mod IDs of the item, in the order the person chose.
  modIds: string[];
  // The folders of the maps of the item, in the order they load; may be empty.
  maps: string[];
  // The Mod IDs this item needs loaded before it (not Workshop IDs: it is what Mods= holds).
  requires: string[];
}

export interface ModRemoveIntent {
  kind: 'mod.remove';
  workshopId: string;
  // What was stored when the intent was created: only the ids of this item.
  modIds: string[];
  maps: string[];
}

export type ModIntent = ModInstallIntent | ModRemoveIntent;

export type OrderWarning =
  // A dependency is neither in Mods= nor in the intents: the mod is added anyway.
  | { code: 'DEPENDENCY_MISSING'; modId: string; dependsOn: string }
  // The file already has the mod before its dependency (an order made by hand): left as it is.
  | { code: 'DEPENDENCY_AFTER_DEPENDENT'; modId: string; dependsOn: string }
  // There is no `Muldraugh, KY` in Map=: the maps of the mods go to the end.
  | { code: 'BASE_MAP_MISSING' };

export type OrderWarningCode = OrderWarning['code'];
