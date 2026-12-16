import { parseComment, type CommentMeta } from './comment';
import { LuaError, type LuaErrorCode } from './errors';

export type LuaValueKind = 'number' | 'boolean' | 'string';

// What the screen draws for the value: a number is an integer unless the file or the comment writes
// it with decimal places.
export type LuaValueType = 'integer' | 'decimal' | 'boolean' | 'text';

export type LuaOptionMeta = CommentMeta & { type: LuaValueType };

interface LuaEntryBase {
  // `Zombies`, or `ZombieConfig.PopulationMultiplier` for an option inside a table.
  path: string;
  // The value exactly as the file has it (`1.0`, `"abc"`), so that writing it back changes nothing.
  literal: string;
  // The line of the key, starting at 1.
  line: number;
  // Where the literal is in the text that was read (the BOM, if any, counts): `text.slice(valueStart,
  // valueEnd) === literal`.
  valueStart: number;
  valueEnd: number;
  // The table that holds the option (the name of a game section or of a mod); absent in the root.
  table?: string;
}

type LuaValue =
  | { kind: 'number'; value: number }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'string'; value: string };

type RawLuaEntry = LuaEntryBase & LuaValue;

export type LuaEntry = RawLuaEntry & {
  // What the comment right above the option says; empty for an option without comment.
  meta: LuaOptionMeta;
};

// The real file has a few dozen KB; one much bigger is a sign that something is wrong.
export const MAX_LUA_BYTES = 1024 * 1024;

const ROOT = 'SandboxVars';
const BOM = '﻿';

const KEY = /[A-Za-z_][A-Za-z0-9_]*/y;
const NUMBER = /-?\d+(?:\.\d+)?/y;
const BLOCK_COMMENT = /--\[=*\[/y;
const REST_OF_LINE = /[^\r\n]*/y;
const WORD_PART = /[A-Za-z0-9_.]/;

const ESCAPES: Record<string, string> = {
  '"': '"',
  "'": "'",
  '\\': '\\',
  n: '\n',
  r: '\r',
  t: '\t',
};

interface Cursor {
  text: string;
  position: number;
  // Of the position, starting at 1.
  line: number;
}

function fail(code: LuaErrorCode, message: string, details: { key?: string; line: number }): never {
  throw new LuaError(code, message, details);
}

function unsupported(cursor: Cursor, key?: string): never {
  return fail('LUA_UNSUPPORTED', 'The SandboxVars.lua has Lua that the reader does not support', {
    ...(key === undefined ? {} : { key }),
    line: cursor.line,
  });
}

function unexpectedEnd(cursor: Cursor, key?: string): never {
  return fail('LUA_UNEXPECTED_END', 'The SandboxVars.lua ends before it should', {
    ...(key === undefined ? {} : { key }),
    line: cursor.line,
  });
}

function assertSize(text: string): void {
  // A text this short cannot reach the limit even with three bytes for each character.
  if (text.length * 3 <= MAX_LUA_BYTES) return;
  if (new TextEncoder().encode(text).length <= MAX_LUA_BYTES) return;
  throw new LuaError('LUA_TOO_LARGE', 'The SandboxVars.lua is too large');
}

function matchAt(pattern: RegExp, cursor: Cursor): string | undefined {
  pattern.lastIndex = cursor.position;
  return pattern.exec(cursor.text)?.[0];
}

// Spaces, line breaks (`\r\n`, `\n` or `\r`, counted as Lua does) and `--` comments.
function skipTrivia(cursor: Cursor): void {
  for (;;) {
    const char = cursor.text[cursor.position];
    if (char === '\n' || char === '\r') {
      cursor.position += char === '\r' && cursor.text[cursor.position + 1] === '\n' ? 2 : 1;
      cursor.line += 1;
      continue;
    }
    if (char === ' ' || char === '\t' || char === '\f' || char === '\v') {
      cursor.position += 1;
      continue;
    }
    if (char !== '-' || cursor.text[cursor.position + 1] !== '-') return;
    if (matchAt(BLOCK_COMMENT, cursor) !== undefined) unsupported(cursor);
    cursor.position += matchAt(REST_OF_LINE, cursor)?.length ?? 0;
  }
}

// The first thing after the BOM must be `SandboxVars = {`.
function openRoot(cursor: Cursor): void {
  const missing = () =>
    fail('LUA_ROOT_MISSING', 'The SandboxVars.lua has no SandboxVars = { block', {
      line: cursor.line,
    });

  if (cursor.text.startsWith(BOM)) cursor.position = 1;
  skipTrivia(cursor);
  if (matchAt(KEY, cursor) !== ROOT) return missing();
  cursor.position += ROOT.length;

  skipTrivia(cursor);
  if (cursor.position >= cursor.text.length) return unexpectedEnd(cursor);
  if (cursor.text[cursor.position] !== '=') return missing();
  cursor.position += 1;

  skipTrivia(cursor);
  if (cursor.position >= cursor.text.length) return unexpectedEnd(cursor);
  if (cursor.text[cursor.position] !== '{') return missing();
  cursor.position += 1;
}

type Value = LuaValue & { end: number };

function readNumber(cursor: Cursor, key: string): Value {
  const literal = matchAt(NUMBER, cursor);
  if (literal === undefined) return unsupported(cursor, key);
  const end = cursor.position + literal.length;
  // `1e3`, `0x10`, `1.` and the like: the game does not write them (see the E12-01 spike).
  if (WORD_PART.test(cursor.text[end] ?? '')) return unsupported(cursor, key);
  return { kind: 'number', value: Number(literal), end };
}

function readBoolean(cursor: Cursor, key: string): Value {
  const word = matchAt(KEY, cursor);
  if (word === undefined) return unsupported(cursor, key);
  const end = cursor.position + word.length;
  // A file cut in the middle of the word.
  const cut = end >= cursor.text.length && ('true'.startsWith(word) || 'false'.startsWith(word));
  if (cut) return unexpectedEnd(cursor, key);
  if (word !== 'true' && word !== 'false') return unsupported(cursor, key);
  if (WORD_PART.test(cursor.text[end] ?? '')) return unsupported(cursor, key);
  return { kind: 'boolean', value: word === 'true', end };
}

function readString(cursor: Cursor, key: string): Value {
  const { text } = cursor;
  const quote = text[cursor.position];
  let value = '';
  let index = cursor.position + 1;
  for (;;) {
    const char = text[index];
    if (char === undefined) return unexpectedEnd(cursor, key);
    if (char === '\n' || char === '\r') return unsupported(cursor, key);
    if (char === quote) return { kind: 'string', value, end: index + 1 };
    if (char !== '\\') {
      value += char;
      index += 1;
      continue;
    }
    const escaped = text[index + 1];
    if (escaped === undefined) return unexpectedEnd(cursor, key);
    const replacement = ESCAPES[escaped];
    if (replacement === undefined) return unsupported(cursor, key);
    value += replacement;
    index += 2;
  }
}

function readValue(cursor: Cursor, key: string): Value {
  const char = cursor.text[cursor.position] ?? '';
  if (char === '"' || char === "'") return readString(cursor, key);
  if (char === '-' || (char >= '0' && char <= '9')) return readNumber(cursor, key);
  return readBoolean(cursor, key);
}

// After a field: a comma, the end of the table, or nothing else. This is what turns a `..`, a call
// or a second value into an error.
function endField(cursor: Cursor, key: string): void {
  skipTrivia(cursor);
  const char = cursor.text[cursor.position];
  if (char === undefined) return unexpectedEnd(cursor, key);
  if (char === ',') cursor.position += 1;
  else if (char !== '}') return unsupported(cursor, key);
}

// Reads the fields up to the `}` that closes the table; `table` is the name of the table that is
// being read, or undefined for the root.
function readTable(cursor: Cursor, entries: RawLuaEntry[], table?: string): void {
  const seen = new Set<string>();
  for (;;) {
    skipTrivia(cursor);
    const char = cursor.text[cursor.position];
    if (char === undefined) return unexpectedEnd(cursor, table);
    if (char === '}') {
      cursor.position += 1;
      return;
    }
    // A comma left over, as in `a = 1,,`: accepted.
    if (char === ',') {
      cursor.position += 1;
      continue;
    }

    const key = matchAt(KEY, cursor);
    if (key === undefined) return unsupported(cursor);
    const line = cursor.line;
    cursor.position += key.length;
    skipTrivia(cursor);
    if (cursor.position >= cursor.text.length) return unexpectedEnd(cursor, key);
    if (cursor.text[cursor.position] !== '=') return unsupported(cursor);
    cursor.position += 1;

    const path = table === undefined ? key : `${table}.${key}`;
    if (seen.has(key)) {
      return fail('LUA_KEY_DUPLICATED', 'The SandboxVars.lua repeats a key in the same table', {
        key: path,
        line,
      });
    }
    seen.add(key);

    skipTrivia(cursor);
    if (cursor.position >= cursor.text.length) return unexpectedEnd(cursor, path);
    if (cursor.text[cursor.position] === '{') {
      if (table !== undefined) {
        return fail('LUA_TOO_DEEP', 'The SandboxVars.lua has tables inside tables of tables', {
          key: path,
          line,
        });
      }
      cursor.position += 1;
      readTable(cursor, entries, key);
      endField(cursor, path);
      continue;
    }

    const valueStart = cursor.position;
    const { end, ...parsed } = readValue(cursor, path);
    cursor.position = end;
    const base = {
      path,
      literal: cursor.text.slice(valueStart, end),
      line,
      valueStart,
      valueEnd: end,
      ...(table === undefined ? {} : { table }),
    };
    entries.push({ ...base, ...parsed });
    endField(cursor, path);
  }
}

const LINE_BREAK = /\r\n|\n|\r/;
const COMMENT_LINE = /^\s*--/;
const COMMENT_TEXT = /^\s*--+ ?/;

// The `--` lines right above the line of the key, with no blank line between them, without the
// dashes. A key that does not start its line (`a = 1, b = 2`) has none: the comment is of the first.
function commentAbove(lines: readonly string[], entry: RawLuaEntry): string[] {
  const name = entry.path.slice(entry.path.lastIndexOf('.') + 1);
  const own = new RegExp(`^\\s*${name}\\s*=`);
  if (!own.test(lines[entry.line - 1] ?? '')) return [];

  const comment: string[] = [];
  for (let index = entry.line - 2; index >= 0; index -= 1) {
    const line = lines[index] ?? '';
    if (!COMMENT_LINE.test(line)) break;
    comment.unshift(line.replace(COMMENT_TEXT, ''));
  }
  return comment;
}

function typeOf(entry: RawLuaEntry, decimal: boolean): LuaValueType {
  if (entry.kind === 'boolean') return 'boolean';
  if (entry.kind === 'string') return 'text';
  return decimal || entry.literal.includes('.') ? 'decimal' : 'integer';
}

function withMeta(lines: readonly string[], entry: RawLuaEntry): LuaEntry {
  const { decimal, ...meta } = parseComment(commentAbove(lines, entry));
  return { ...entry, meta: { ...meta, type: typeOf(entry, decimal) } };
}

// Reads the options of a `SandboxVars.lua`, with the exact place of each value in the text and what
// the comment above each one says. It reads only the part of Lua that the game writes and never
// runs anything: what is outside it is refused. The text is as it came from the disk (the BOM, if
// any, stays at the start).
export function readSandboxVars(text: string): LuaEntry[] {
  assertSize(text);
  const cursor: Cursor = { text, position: 0, line: 1 };
  openRoot(cursor);

  const entries: RawLuaEntry[] = [];
  readTable(cursor, entries);

  skipTrivia(cursor);
  if (cursor.position < text.length) return unsupported(cursor);

  const lines = (text.startsWith(BOM) ? text.slice(1) : text).split(LINE_BREAK);
  return entries.map((entry) => withMeta(lines, entry));
}
