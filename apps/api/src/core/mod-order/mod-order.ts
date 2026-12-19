import type { ModLines } from '../ini';
import { ModOrderError } from './errors';
import type { ModInstallIntent, ModIntent, ModRemoveIntent, OrderWarning } from './types';

// The map every game has: the maps of the mods load before it.
export const BASE_MAP = 'Muldraugh, KY';

export interface ApplyResult {
  lines: ModLines;
  warnings: OrderWarning[];
}

// What the file has is never reordered, only added to or removed from: an administrator may have
// put it in an order of their own. Applying an intent twice gives what applying it once gives.
export function applyIntents(current: ModLines, intents: readonly ModIntent[]): ApplyResult {
  const lines: ModLines = {
    mods: [...current.mods],
    workshopItems: [...current.workshopItems],
    map: [...current.map],
  };

  for (const intent of groupInstalls(intents)) {
    if (Array.isArray(intent)) {
      for (const install of sortByDependency(intent)) installMod(lines, install);
      continue;
    }
    remove(lines, intent);
  }

  return { lines, warnings: warningsFor(lines, intents) };
}

// Installs that come one after the other are one group, ordered among themselves; a removal
// between two installs is a step of its own, so the order of the intents is kept.
function groupInstalls(intents: readonly ModIntent[]): (ModInstallIntent[] | ModRemoveIntent)[] {
  const steps: (ModInstallIntent[] | ModRemoveIntent)[] = [];
  for (const intent of intents) {
    if (intent.kind === 'mod.remove') {
      steps.push(intent);
      continue;
    }
    const last = steps.at(-1);
    if (Array.isArray(last)) last.push(intent);
    else steps.push([intent]);
  }
  return steps;
}

// Kahn's algorithm, taking the first of the ones that are free, so what does not depend on
// anything keeps the order it was asked in.
function sortByDependency(installs: ModInstallIntent[]): ModInstallIntent[] {
  const waitsFor = installs.map((install, index) =>
    installs.flatMap((other, otherIndex) =>
      otherIndex !== index && other.modIds.some((id) => install.requires.includes(id))
        ? [otherIndex]
        : [],
    ),
  );

  const sorted: number[] = [];
  const pending = new Set(installs.keys());
  while (pending.size > 0) {
    const free = [...pending].find((index) =>
      (waitsFor[index] ?? []).every((dependency) => !pending.has(dependency)),
    );
    if (free === undefined) {
      const workshopIds = [...pending].map(
        (index) => (installs[index] as ModInstallIntent).workshopId,
      );
      throw new ModOrderError(
        'MOD_DEPENDENCY_CYCLE',
        'The mods wait for each other, so there is no order to load them',
        workshopIds,
      );
    }
    pending.delete(free);
    sorted.push(free);
  }
  return sorted.map((index) => installs[index] as ModInstallIntent);
}

function installMod(lines: ModLines, intent: ModInstallIntent): void {
  if (!lines.workshopItems.includes(intent.workshopId)) lines.workshopItems.push(intent.workshopId);

  const needs = intent.requires.filter((id) => !intent.modIds.includes(id));
  // Where the Mod ID before this one went, when that one was added now: the ids of an item keep
  // the order they were given in.
  let previous = -1;
  for (const modId of intent.modIds) {
    if (lines.mods.includes(modId)) {
      previous = -1;
      continue;
    }
    const afterDependencies =
      lines.mods.reduce((last, id, index) => (needs.includes(id) ? index : last), -1) + 1;
    const position =
      afterDependencies === 0 ? lines.mods.length : Math.max(afterDependencies, previous + 1);
    lines.mods.splice(position, 0, modId);
    previous = position;
  }

  for (const map of intent.maps) {
    if (lines.map.includes(map)) continue;
    const base = lines.map.indexOf(BASE_MAP);
    lines.map.splice(base === -1 ? lines.map.length : base, 0, map);
  }
}

function remove(lines: ModLines, intent: ModRemoveIntent): void {
  lines.mods = lines.mods.filter((id) => !intent.modIds.includes(id));
  lines.workshopItems = lines.workshopItems.filter((id) => id !== intent.workshopId);
  lines.map = lines.map.filter((map) => map === BASE_MAP || !intent.maps.includes(map));
}

// Only for the installs that are still in the file after all the intents.
function warningsFor(lines: ModLines, intents: readonly ModIntent[]): OrderWarning[] {
  const warnings: OrderWarning[] = [];
  const seen = new Set<string>();
  const add = (warning: OrderWarning) => {
    const key = JSON.stringify(warning);
    if (seen.has(key)) return;
    seen.add(key);
    warnings.push(warning);
  };

  const installs = intents.filter((intent) => intent.kind === 'mod.install');
  for (const intent of installs) {
    for (const modId of intent.modIds) {
      const at = lines.mods.indexOf(modId);
      if (at === -1) continue;
      for (const dependsOn of intent.requires) {
        if (intent.modIds.includes(dependsOn)) continue;
        const dependencyAt = lines.mods.indexOf(dependsOn);
        if (dependencyAt === -1) add({ code: 'DEPENDENCY_MISSING', modId, dependsOn });
        else if (dependencyAt > at) add({ code: 'DEPENDENCY_AFTER_DEPENDENT', modId, dependsOn });
      }
    }
  }

  const placesMaps = installs.some((intent) => intent.maps.some((map) => lines.map.includes(map)));
  if (placesMaps && !lines.map.includes(BASE_MAP)) add({ code: 'BASE_MAP_MISSING' });
  return warnings;
}
