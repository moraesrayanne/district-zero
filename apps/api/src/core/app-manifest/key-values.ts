// The text format of Valve (KeyValues) that the appmanifest uses: quoted keys and values, blocks
// between braces, a backslash and a double quote as escapes, and `//` comments.
export interface KeyValues {
  [key: string]: string | KeyValues;
}

type Token = { kind: 'text'; value: string } | { kind: 'open' } | { kind: 'close' };

const ESCAPES: Record<string, string> = { n: '\n', t: '\t', '\\': '\\', '"': '"' };

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (char === undefined) break;
    if (/\s/.test(char)) {
      index += 1;
    } else if (char === '/' && text[index + 1] === '/') {
      while (index < text.length && text[index] !== '\n') index += 1;
    } else if (char === '{') {
      tokens.push({ kind: 'open' });
      index += 1;
    } else if (char === '}') {
      tokens.push({ kind: 'close' });
      index += 1;
    } else if (char === '"') {
      let value = '';
      index += 1;
      for (;;) {
        const next = text[index];
        // A file cut in the middle of a string.
        if (next === undefined) throw new Error('unterminated string');
        index += 1;
        if (next === '"') break;
        if (next !== '\\') {
          value += next;
          continue;
        }
        const escaped = text[index];
        if (escaped === undefined) throw new Error('unterminated string');
        index += 1;
        value += ESCAPES[escaped] ?? escaped;
      }
      tokens.push({ kind: 'text', value });
    } else {
      throw new Error('unexpected character');
    }
  }
  return tokens;
}

function parseBlock(tokens: Token[], start: number, nested: boolean): [KeyValues, number] {
  const block: KeyValues = {};
  let index = start;
  for (;;) {
    const key = tokens[index];
    if (key === undefined) {
      if (nested) throw new Error('block not closed');
      return [block, index];
    }
    if (key.kind === 'close') {
      if (!nested) throw new Error('unexpected }');
      return [block, index + 1];
    }
    if (key.kind !== 'text') throw new Error('a key was expected');
    const value = tokens[index + 1];
    if (value?.kind === 'text') {
      block[key.value] = value.value;
      index += 2;
    } else if (value?.kind === 'open') {
      const [child, next] = parseBlock(tokens, index + 2, true);
      block[key.value] = child;
      index = next;
    } else {
      throw new Error('a value was expected');
    }
  }
}

// Throws on text that is not well formed, a cut file included.
export function parseKeyValues(text: string): KeyValues {
  return parseBlock(tokenize(text), 0, false)[0];
}

// The child of a block by its name; the keys of the KeyValues are not case sensitive.
export function lookup(block: KeyValues, name: string): string | KeyValues | undefined {
  const key = Object.keys(block).find(
    (candidate) => candidate.toLowerCase() === name.toLowerCase(),
  );
  return key === undefined ? undefined : block[key];
}
