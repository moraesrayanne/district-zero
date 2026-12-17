import { LuaError, type LuaErrorCode } from './errors';
import { readSandboxVars, type LuaEntry } from './lua';

export type SandboxValueInput = number | boolean | string;

export interface SandboxChange {
  // `Zombies`, or `ZombieConfig.PopulationMultiplier`: a path that the file already has.
  path: string;
  value: SandboxValueInput;
}

export interface SandboxReplacement {
  text: string;
  // One item for each change asked for, in the same order. `previous` and `applied` are the Lua
  // literal as it is in the file before and after (`4`, `1.0`, `true`, `"abc"`); when the value
  // does not change, both are the literal the file already has.
  applied: { path: string; previous: string; applied: string }[];
}

// The file is code that the game runs, so a text is never escaped: whatever could change what the
// line does is refused. The quote and the backslash end or bend the string, `--` and `]]` start a
// comment or close a long bracket, and every other character that is not printable (control,
// format such as the direction marks, line separators, lone surrogates) could hide what the line
// says. The same rule as `SandboxText` of @dz/shared, a little stricter.
const BREAKS_THE_LUA = /["\\\p{C}\u2028\u2029]|--|\]\]/u;
const TEXT_MAX = 200;
const MAX_DECIMAL_PLACES = 6;

// A text the writer accepts: printable, short, with nothing that could change what the file does.
export function isWritableText(value: string): boolean {
  return value.length <= TEXT_MAX && !BREAKS_THE_LUA.test(value);
}

function fail(code: LuaErrorCode, message: string, path: string): never {
  throw new LuaError(code, message, { key: path });
}

function invalid(path: string): never {
  return fail('LUA_INVALID_VALUE', 'The new value is not valid for this option', path);
}

// A decimal as the game writes it: a point and at least one place (`1.0`, `0.65`).
function decimalLiteral(value: number, path: string): string {
  if (!Number.isFinite(value)) return invalid(path);
  const shortest = String(value);
  // Scientific notation (`1e21`, `1e-7`): the reader does not accept it and the game does not write it.
  if (shortest.includes('e')) return invalid(path);
  const [, places = ''] = shortest.split('.');
  if (places.length > MAX_DECIMAL_PLACES) return invalid(path);
  return shortest.includes('.') ? shortest : `${shortest}.0`;
}

function integerLiteral(value: number, path: string): string {
  if (!Number.isSafeInteger(value)) return invalid(path);
  return String(value);
}

// The literal of the new value, or undefined when it is the value that the file already has (the
// piece is then left alone, even when the file writes it another way, as `0.80` for `0.8`). Throws
// when the value does not fit the option: the kind has to be the one of the value that is in the
// file, and a number follows the way the option is drawn (integer or decimal).
function literalFor(entry: LuaEntry, value: unknown): string | undefined {
  const { path } = entry;
  const kind = typeof value;
  if (kind !== 'number' && kind !== 'boolean' && kind !== 'string') return invalid(path);
  if (kind !== entry.kind) {
    return fail('LUA_TYPE_MISMATCH', 'The new value is not of the type of this option', path);
  }
  if (entry.value === value) return undefined;

  if (typeof value === 'number') {
    return entry.meta.type === 'decimal'
      ? decimalLiteral(value, path)
      : integerLiteral(value, path);
  }
  if (typeof value === 'boolean') return String(value);
  if (typeof value !== 'string' || !isWritableText(value)) return invalid(path);
  return `"${value}"`;
}

interface Edit {
  start: number;
  end: number;
  literal: string;
}

// After the replacement the file has to read as before, except for the values that were asked for.
// A failure here is a bug, not an input of the caller, so nothing is returned.
function verify(before: readonly LuaEntry[], text: string, literals: Map<string, string>): void {
  const broken = (): never => {
    throw new LuaError('LUA_VERIFY_FAILED', 'The new SandboxVars.lua does not read as expected');
  };

  let after: LuaEntry[];
  try {
    after = readSandboxVars(text);
  } catch {
    return broken();
  }
  if (after.length !== before.length) return broken();

  before.forEach((old, index) => {
    const next = after[index];
    if (next === undefined || next.path !== old.path || next.kind !== old.kind) return broken();
    if (next.line !== old.line || next.table !== old.table) return broken();
    if (JSON.stringify(next.meta) !== JSON.stringify(old.meta)) return broken();
    if (next.literal !== (literals.get(old.path) ?? old.literal)) return broken();
  });
}

// The text with the options of `changes` set to the new values, and every other byte as it was: the
// comments, the order, the spaces, the commas, the line breaks and the BOM. It only swaps the
// literal of an option that the file already has, never adds one, and refuses a value that does not
// fit the type of the option or could change what the file does (see BREAKS_THE_LUA); it never
// escapes. The result is read again before it is returned. Throws LuaError (the ones of
// readSandboxVars, LUA_KEY_DUPLICATED for a path asked twice, LUA_KEY_MISSING, LUA_TYPE_MISMATCH,
// LUA_INVALID_VALUE, LUA_VERIFY_FAILED); a value never goes in the error, only the path.
export function replaceSandboxValues(
  text: string,
  changes: readonly SandboxChange[],
): SandboxReplacement {
  const entries = readSandboxVars(text);
  const byPath = new Map(entries.map((entry) => [entry.path, entry]));

  const asked = new Set<string>();
  const edits: Edit[] = [];
  const literals = new Map<string, string>();
  const applied: SandboxReplacement['applied'] = [];

  for (const { path, value } of changes) {
    if (asked.has(path)) {
      return fail('LUA_KEY_DUPLICATED', 'The same option was asked to change twice', path);
    }
    asked.add(path);

    const entry = byPath.get(path);
    if (entry === undefined) {
      return fail('LUA_KEY_MISSING', 'The SandboxVars.lua has no such option', path);
    }

    const literal = literalFor(entry, value);
    if (literal === undefined) {
      applied.push({ path, previous: entry.literal, applied: entry.literal });
      continue;
    }
    applied.push({ path, previous: entry.literal, applied: literal });
    literals.set(path, literal);
    edits.push({ start: entry.valueStart, end: entry.valueEnd, literal });
  }

  if (edits.length === 0) return { text, applied };

  // From the end to the start, so the positions of the ones before do not move.
  const result = [...edits]
    .sort((a, b) => b.start - a.start)
    .reduce(
      (current, edit) => current.slice(0, edit.start) + edit.literal + current.slice(edit.end),
      text,
    );

  verify(entries, result, literals);
  return { text: result, applied };
}

export interface LiteralRestore {
  path: string;
  // The Lua literal as the file had it (`4`, `1.0`, `true`, `"abc"`), to go back with the same bytes.
  literal: string;
}

export type RestoreSkip = 'missing' | 'unreadable';

export interface LiteralRestoration {
  text: string;
  // The options put back, and those that were not, with why: the file has no such option any more
  // (`missing`), or the literal is not one the reader recognizes for the type of the option
  // (`unreadable`). The rest is restored all the same.
  restored: string[];
  skipped: { path: string; reason: RestoreSkip }[];
}

// What the reader makes of a literal alone: the kind it is, or undefined when it is not exactly one
// number, yes-or-no or safe text. Never throws.
function recognizedKind(literal: string): LuaEntry['kind'] | undefined {
  if (literal.trim() !== literal || literal === '') return undefined;
  let entries: LuaEntry[];
  try {
    entries = readSandboxVars(`SandboxVars = {\n    K = ${literal},\n}\n`);
  } catch {
    return undefined;
  }
  const [entry, ...rest] = entries;
  if (entry === undefined || rest.length > 0 || entry.path !== 'K' || entry.literal !== literal) {
    return undefined;
  }
  if (typeof entry.value === 'string' && !isWritableText(entry.value)) return undefined;
  return entry.kind;
}

// The undo of `replaceSandboxValues`: puts the literals that the file had before, byte for byte
// (`1.0` goes back as `1.0`, never as `1`). A literal is accepted only if the reader recognizes it
// as a number, a yes-or-no or a safe text of the type of the option, the same that the game wrote;
// anything else, and an option that is gone from the file, is left out and reported, and the rest
// goes back. Throws LuaError only for a file that cannot be read, a path asked twice or a result
// that does not read as expected.
export function restoreSandboxLiterals(
  text: string,
  restores: readonly LiteralRestore[],
): LiteralRestoration {
  const entries = readSandboxVars(text);
  const byPath = new Map(entries.map((entry) => [entry.path, entry]));

  const asked = new Set<string>();
  const edits: Edit[] = [];
  const literals = new Map<string, string>();
  const restored: string[] = [];
  const skipped: LiteralRestoration['skipped'] = [];

  for (const { path, literal } of restores) {
    if (asked.has(path)) {
      return fail('LUA_KEY_DUPLICATED', 'The same option was asked to change twice', path);
    }
    asked.add(path);

    const entry = byPath.get(path);
    if (entry === undefined) {
      skipped.push({ path, reason: 'missing' });
      continue;
    }
    if (recognizedKind(literal) !== entry.kind) {
      skipped.push({ path, reason: 'unreadable' });
      continue;
    }
    restored.push(path);
    if (entry.literal === literal) continue;
    literals.set(path, literal);
    edits.push({ start: entry.valueStart, end: entry.valueEnd, literal });
  }

  if (edits.length === 0) return { text, restored, skipped };

  const result = [...edits]
    .sort((a, b) => b.start - a.start)
    .reduce(
      (current, edit) => current.slice(0, edit.start) + edit.literal + current.slice(edit.end),
      text,
    );
  verify(entries, result, literals);
  return { text: result, restored, skipped };
}
