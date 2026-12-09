import { IniError } from './errors';

// The three lines of the district.ini the dashboard may read and change. Every item is as the file
// has it (the `\` that Mods= may carry in front of an id is left out, see below).
export interface ModLines {
  // `Mods=`: the ids the game loads.
  mods: string[];
  // `WorkshopItems=`: the ids of the Workshop items the server downloads.
  workshopItems: string[];
  // `Map=`: the folders of the maps, in the order they load.
  map: string[];
}

// The file has a few KB; one much bigger is a sign that something is wrong.
export const MAX_INI_BYTES = 1024 * 1024;

const FILE_KEYS = { mods: 'Mods', workshopItems: 'WorkshopItems', map: 'Map' } as const;
const LIST_NAMES = Object.keys(FILE_KEYS) as (keyof ModLines)[];

const BOM = '\uFEFF';
const PREFIX = '\\';

// What would break the format of the file inside an item: the separators, any control character
// (a line break would start a new key) and the line separators of Unicode.
const BREAKS_FORMAT = /[;=\p{Cc}\u2028\u2029]/u;
const WORKSHOP_ID = /^\d{1,20}$/;

interface Line {
  text: string;
  // `\r\n`, `\n`, `\r` or nothing (the last line of a file that does not end with a break).
  separator: string;
}

// The separator of each line stays with it, so putting the parts back together gives the same text.
function splitLines(text: string): Line[] {
  const lines: Line[] = [];
  const pattern = /([^\r\n]*)(\r\n|\n|\r|$)/gy;
  while (pattern.lastIndex <= text.length) {
    const match = pattern.exec(text);
    if (!match) break;
    lines.push({ text: match[1] ?? '', separator: match[2] ?? '' });
    if (match[2] === '') break;
  }
  return lines;
}

const joinLines = (lines: Line[]) => lines.map(({ text, separator }) => text + separator).join('');

function assertSize(text: string): void {
  // A text this short cannot reach the limit even with three bytes for each character.
  if (text.length * 3 <= MAX_INI_BYTES) return;
  if (new TextEncoder().encode(text).length <= MAX_INI_BYTES) return;
  throw new IniError('INI_TOO_LARGE', 'The district.ini is too large');
}

// Where the key starts in the line: after the BOM that only the first line may have.
const keyOffset = (index: number, line: Line) => (index === 0 && line.text.startsWith(BOM) ? 1 : 0);

function findLine(lines: Line[], key: string): number {
  const prefix = `${key}=`;
  const found = lines.flatMap((line, index) =>
    line.text.startsWith(prefix, keyOffset(index, line)) ? [index] : [],
  );
  const [first, second] = found;
  if (first === undefined) {
    throw new IniError('INI_KEY_MISSING', `The district.ini has no ${key}= line`, { key });
  }
  if (second !== undefined) {
    throw new IniError('INI_KEY_DUPLICATED', `The district.ini has more than one ${key}= line`, {
      key,
      line: second + 1,
    });
  }
  return first;
}

// The items of a line, as they are in the file; empty ones (a `;` left at the end) are not items.
function itemsOf(line: Line, index: number, key: string): string[] {
  const value = line.text.slice(keyOffset(index, line) + key.length + 1);
  return value.split(';').filter((item) => item !== '');
}

function withoutPrefix(name: keyof ModLines, items: string[]): string[] {
  if (name !== 'mods') return items;
  return items.map((item) => (item.startsWith(PREFIX) ? item.slice(PREFIX.length) : item));
}

// The B42 may write `Mods=\idA;\idB`. The new items follow the style the line already has: with
// the prefix only when every item that is there has it.
function usesPrefix(items: string[]): boolean {
  return items.length > 0 && items.every((item) => item.startsWith(PREFIX));
}

function assertItems(name: keyof ModLines, items: string[], line: number): void {
  const key = FILE_KEYS[name];
  items.forEach((item, position) => {
    const valid =
      name === 'workshopItems'
        ? WORKSHOP_ID.test(item)
        : item !== '' &&
          item === item.trim() &&
          !BREAKS_FORMAT.test(item) &&
          !(name === 'mods' && item.startsWith(PREFIX));
    if (valid) return;
    throw new IniError('INI_INVALID_VALUE', `Item ${position + 1} of ${key}= is not valid`, {
      key,
      line,
      item: position + 1,
    });
  });
}

const sameItems = (a: string[], b: string[]) =>
  a.length === b.length && a.every((item, position) => item === b[position]);

// The three lists of the text. Throws IniError (INI_TOO_LARGE, INI_KEY_MISSING,
// INI_KEY_DUPLICATED). It reads nothing else from the file.
export function readModLines(text: string): ModLines {
  assertSize(text);
  const lines = splitLines(text);
  const read = (name: keyof ModLines) => {
    const key = FILE_KEYS[name];
    const index = findLine(lines, key);
    return withoutPrefix(name, itemsOf(lines[index] as Line, index, key));
  };
  return { mods: read('mods'), workshopItems: read('workshopItems'), map: read('map') };
}

// The text with the given lists in place of the ones of the file, and every other byte as it was.
// A list that does not change keeps its line untouched (spaces and a `;` at the end included), so
// replacing a list with itself returns the same text. Throws IniError (INI_TOO_LARGE,
// INI_KEY_MISSING, INI_KEY_DUPLICATED, INI_INVALID_VALUE); it never adds a line.
export function replaceModLines(text: string, next: Partial<ModLines>): string {
  assertSize(text);
  const lines = splitLines(text);
  const changed = new Map<number, Line>();

  for (const name of LIST_NAMES) {
    const items = next[name];
    if (items === undefined) continue;
    const key = FILE_KEYS[name];
    const index = findLine(lines, key);
    const line = lines[index] as Line;
    const current = itemsOf(line, index, key);
    if (sameItems(withoutPrefix(name, current), items)) continue;
    assertItems(name, items, index + 1);

    const written = name === 'mods' && usesPrefix(current) ? items.map((i) => PREFIX + i) : items;
    const start = keyOffset(index, line) + key.length + 1;
    changed.set(index, { ...line, text: line.text.slice(0, start) + written.join(';') });
  }

  return joinLines(lines.map((line, index) => changed.get(index) ?? line));
}
