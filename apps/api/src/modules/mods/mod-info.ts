// The mod.info of a mod: lines `key=value`. Only a few keys matter, and nothing is interpreted
// beyond that (no evaluation, no includes).
export const MAX_MOD_INFO_BYTES = 64 * 1024;

export interface ModInfo {
  name: string | null;
  // The Mod ID the game uses in Mods=.
  id: string | null;
  // The Mod IDs this mod needs, from every `require=` line.
  require: string[];
  poster: string | null;
}

export class ModInfoError extends Error {
  readonly code = 'MOD_INFO_TOO_LARGE';

  constructor() {
    super('The mod.info is too large');
    this.name = 'ModInfoError';
  }
}

const BOM = '\uFEFF';

// `require=` takes Mod IDs separated by commas; the B42 may put a `\` in front of each one.
function requiredIds(value: string): string[] {
  return value
    .split(/[,;]/)
    .map((item) => item.trim().replace(/^\\+/, '').trim())
    .filter((item) => item !== '');
}

// Throws ModInfoError for text over 64 KB. A line without `=` or with an empty value is ignored,
// and a repeated key keeps its first value (only `require` collects every line).
export function readModInfo(text: string): ModInfo {
  if (Buffer.byteLength(text, 'utf8') > MAX_MOD_INFO_BYTES) throw new ModInfoError();

  const info: ModInfo = { name: null, id: null, require: [], poster: null };
  const body = text.startsWith(BOM) ? text.slice(BOM.length) : text;

  for (const line of body.split(/\r\n|\n|\r/)) {
    const separator = line.indexOf('=');
    if (separator < 0) continue;
    const key = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();
    if (value === '') continue;

    if (key === 'require') info.require.push(...requiredIds(value));
    else if (key === 'name') info.name ??= value;
    else if (key === 'id') info.id ??= value;
    else if (key === 'poster') info.poster ??= value;
  }
  info.require = [...new Set(info.require)];
  return info;
}
