import { parseKeyValues, type KeyValues } from './key-values';

export interface AppManifest {
  // The build number of Steam, as text.
  buildId: string;
  // When Steam last updated the app.
  lastUpdated: Date;
  // The beta branch the server follows (the Build 42 is on one); null when there is none.
  branch: string | null;
}

// Keys of the KeyValues are not case sensitive.
function child(block: KeyValues, name: string): string | KeyValues | undefined {
  const key = Object.keys(block).find(
    (candidate) => candidate.toLowerCase() === name.toLowerCase(),
  );
  return key === undefined ? undefined : block[key];
}

function text(block: KeyValues, name: string): string | undefined {
  const value = child(block, name);
  return typeof value === 'string' ? value : undefined;
}

function section(block: KeyValues, name: string): KeyValues | undefined {
  const value = child(block, name);
  return typeof value === 'object' ? value : undefined;
}

// The text of an appmanifest_<app>.acf to what the dashboard shows. It reads three keys and
// nothing else: `LastOwner`, the SteamID of whoever installed the game, is never taken.
// null when the file is cut, is not an appmanifest or has no valid build number or date.
export function parseAppManifest(source: string): AppManifest | null {
  let root: KeyValues;
  try {
    root = parseKeyValues(source);
  } catch {
    return null;
  }

  const state = section(root, 'AppState');
  if (!state) return null;
  const buildId = text(state, 'buildid');
  const updated = text(state, 'LastUpdated');
  if (buildId === undefined || !/^\d+$/.test(buildId)) return null;
  if (updated === undefined || !/^\d+$/.test(updated)) return null;

  const beta = text(section(state, 'UserConfig') ?? {}, 'BetaKey');
  return {
    buildId,
    lastUpdated: new Date(Number(updated) * 1000),
    branch: beta === undefined || beta === '' ? null : beta,
  };
}
