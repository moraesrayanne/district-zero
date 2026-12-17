import { describe, expect, it } from 'vitest';
import { readLuaSample } from '../../test-support/lua-samples';
import {
  LuaError,
  readSandboxVars,
  replaceSandboxValues,
  restoreSandboxLiterals,
  type LuaErrorCode,
  type SandboxChange,
} from './index';

const SAMPLE = readLuaSample('sandbox-vars.lua');
const BOM = '\uFEFF';

function failure(action: () => unknown): LuaError {
  try {
    action();
  } catch (error) {
    if (error instanceof LuaError) return error;
    throw error;
  }
  throw new Error('Expected a LuaError');
}

const set = (path: string, value: SandboxChange['value'], text = SAMPLE) =>
  replaceSandboxValues(text, [{ path, value }]);

const codeOf = (path: string, value: unknown): LuaErrorCode =>
  failure(() => set(path, value as SandboxChange['value'])).code;

// The lines that differ, as [number, before, after].
function changedLines(before: string, after: string): [number, string, string][] {
  const a = before.split('\n');
  const b = after.split('\n');
  expect(b).toHaveLength(a.length);
  return a.flatMap((line, index) =>
    line === b[index] ? [] : [[index + 1, line, b[index] ?? ''] as [number, string, string]],
  );
}

describe('replaceSandboxValues: nothing to change', () => {
  it('returns the same bytes for an empty list', () => {
    const result = replaceSandboxValues(SAMPLE, []);
    expect(Buffer.from(result.text)).toEqual(Buffer.from(SAMPLE));
    expect(result.applied).toEqual([]);
  });

  it('leaves the piece alone when the value is the one the file has', () => {
    const result = replaceSandboxValues(SAMPLE, [
      { path: 'Zombies', value: 4 },
      { path: 'HoursForCorpseRemoval', value: 216 },
      { path: 'TrafficJam', value: true },
      { path: 'LootItemRemovalList', value: '' },
    ]);
    expect(result.text).toBe(SAMPLE);
    expect(result.applied).toEqual([
      { path: 'Zombies', previous: '4', applied: '4' },
      { path: 'HoursForCorpseRemoval', previous: '216.0', applied: '216.0' },
      { path: 'TrafficJam', previous: 'true', applied: 'true' },
      { path: 'LootItemRemovalList', previous: '""', applied: '""' },
    ]);
  });

  it('does not rewrite a decimal that the file spells another way', () => {
    const text = 'SandboxVars = {\n    -- Min: 0.00 Max: 4.00 Default: 0.80\n    Food = 0.80,\n}\n';
    const result = set('Food', 0.8, text);
    expect(result.text).toBe(text);
    expect(result.applied).toEqual([{ path: 'Food', previous: '0.80', applied: '0.80' }]);
  });
});

describe('replaceSandboxValues: one option of each type', () => {
  it('writes an integer without a point', () => {
    const result = set('Zombies', 2);
    expect(changedLines(SAMPLE, result.text)).toEqual([
      [10, '    Zombies = 4,', '    Zombies = 2,'],
    ]);
    expect(result.applied).toEqual([{ path: 'Zombies', previous: '4', applied: '2' }]);
  });

  it('writes a negative integer', () => {
    const result = set('DaysForRottenFoodRemoval', 30);
    expect(result.applied).toEqual([
      { path: 'DaysForRottenFoodRemoval', previous: '-1', applied: '30' },
    ]);
    expect(set('Zombies', -1).applied[0]?.applied).toBe('-1');
  });

  it('writes a decimal with a point and at least one place', () => {
    const whole = set('HoursForCorpseRemoval', 72);
    expect(whole.applied).toEqual([
      { path: 'HoursForCorpseRemoval', previous: '216.0', applied: '72.0' },
    ]);
    expect(changedLines(SAMPLE, whole.text)[0]?.[2]).toBe('    HoursForCorpseRemoval = 72.0,');

    expect(set('FoodLootNew', 1.25).applied[0]?.applied).toBe('1.25');
    expect(set('FoodLootNew', 0).applied[0]?.applied).toBe('0.0');
    expect(set('FoodLootNew', -0).applied[0]?.applied).toBe('0.0');
    expect(set('FoodLootNew', -0.5).applied[0]?.applied).toBe('-0.5');
    expect(set('FoodLootNew', 0.123456).applied[0]?.applied).toBe('0.123456');
  });

  it('writes a decimal when the comment says so, even if the file has it as a whole number', () => {
    const text = 'SandboxVars = {\n    -- Min: 0.00 Max: 4.00 Default: 1.00\n    Rate = 1,\n}\n';
    expect(set('Rate', 2, text).text).toBe(
      'SandboxVars = {\n    -- Min: 0.00 Max: 4.00 Default: 1.00\n    Rate = 2.0,\n}\n',
    );
  });

  it('writes a yes-or-no', () => {
    const result = set('ZombieMigrate', false);
    expect(changedLines(SAMPLE, result.text)).toEqual([
      [12, '    ZombieMigrate = true,', '    ZombieMigrate = false,'],
    ]);
    expect(result.applied).toEqual([{ path: 'ZombieMigrate', previous: 'true', applied: 'false' }]);
    expect(set('PlaceDirtAboveground', true).applied[0]?.applied).toBe('true');
  });

  it('writes a text between double quotes', () => {
    const result = set('LootItemRemovalList', 'Base.Axe; Base.Hammer');
    expect(result.applied).toEqual([
      { path: 'LootItemRemovalList', previous: '""', applied: '"Base.Axe; Base.Hammer"' },
    ]);
    expect(readSandboxVars(result.text).find((e) => e.path === 'LootItemRemovalList')?.value).toBe(
      'Base.Axe; Base.Hammer',
    );
    expect(set('LootItemRemovalList', "it's fine").applied[0]?.applied).toBe('"it\'s fine"');
  });

  it('writes the value of the second text option from a single-quoted original', () => {
    const text = "SandboxVars = {\n    Label = 'old',\n}\n";
    expect(set('Label', 'new', text).text).toBe('SandboxVars = {\n    Label = "new",\n}\n');
  });

  it('changes only that line: every other line is equal, one by one', () => {
    const result = set('FoodLootNew', 1.5);
    const before = SAMPLE.split('\n');
    const after = result.text.split('\n');
    expect(after).toHaveLength(before.length);
    const different = before.flatMap((line, index) => (line === after[index] ? [] : [index]));
    expect(different).toHaveLength(1);
    expect(after[different[0] ?? 0]).toBe('    FoodLootNew = 1.5,');
  });

  it('keeps the comment of the same line and the spaces around the value', () => {
    const text = 'SandboxVars = {\n\tA   =   1   ,   -- note, with comma\n\tB = 2 -- last\n}';
    const result = replaceSandboxValues(text, [
      { path: 'A', value: 10 },
      { path: 'B', value: 20 },
    ]);
    expect(result.text).toBe(
      'SandboxVars = {\n\tA   =   10   ,   -- note, with comma\n\tB = 20 -- last\n}',
    );
  });
});

describe('replaceSandboxValues: line breaks and BOM', () => {
  const changes: SandboxChange[] = [
    { path: 'Zombies', value: 3 },
    { path: 'TrafficJam', value: false },
  ];

  const variants: [string, string][] = [
    ['LF', SAMPLE],
    ['CRLF', SAMPLE.replace(/\n/g, '\r\n')],
    ['CR', SAMPLE.replace(/\n/g, '\r')],
    ['BOM and LF', BOM + SAMPLE],
    ['BOM and CRLF', BOM + SAMPLE.replace(/\n/g, '\r\n')],
    ['no final break', SAMPLE.trimEnd()],
  ];

  it.each(variants)('changes only the values with %s', (_name, text) => {
    const result = replaceSandboxValues(text, changes);
    expect(result.text).toBe(
      text
        .replace('Zombies = 4,', 'Zombies = 3,')
        .replace('TrafficJam = true,', 'TrafficJam = false,'),
    );
    expect(result.text.startsWith(BOM)).toBe(text.startsWith(BOM));
  });

  it.each(variants)('gives the same bytes back for an empty list with %s', (_name, text) => {
    expect(Buffer.from(replaceSandboxValues(text, []).text)).toEqual(Buffer.from(text));
  });

  it.each(variants)('goes and comes back identical with %s', (_name, text) => {
    const done = replaceSandboxValues(text, changes);
    const back = replaceSandboxValues(
      done.text,
      done.applied.map(({ path, previous }) => ({ path, value: readValue(previous) })),
    );
    expect(Buffer.from(back.text)).toEqual(Buffer.from(text));
  });
});

// The value of a literal, for undoing.
function readValue(literal: string): SandboxChange['value'] {
  if (literal === 'true' || literal === 'false') return literal === 'true';
  if (literal.startsWith('"')) return literal.slice(1, -1);
  return Number(literal);
}

describe('replaceSandboxValues: several options at once', () => {
  it('changes three, one of them in a nested table, whatever the order', () => {
    const changes: SandboxChange[] = [
      { path: 'ZombieConfig.PopulationMultiplier', value: 1.2 },
      { path: 'Zombies', value: 3 },
      { path: 'ExampleMod.CustomList', value: 'abc' },
    ];
    const forward = replaceSandboxValues(SAMPLE, changes);
    const reversed = replaceSandboxValues(SAMPLE, [...changes].reverse());

    expect(forward.text).toBe(reversed.text);
    expect(changedLines(SAMPLE, forward.text).map(([, , after]) => after.trim())).toEqual([
      'Zombies = 3,',
      'PopulationMultiplier = 1.2,',
      'CustomList = "abc",',
    ]);
    expect(forward.applied).toEqual([
      { path: 'ZombieConfig.PopulationMultiplier', previous: '0.65', applied: '1.2' },
      { path: 'Zombies', previous: '4', applied: '3' },
      { path: 'ExampleMod.CustomList', previous: '""', applied: '"abc"' },
    ]);
  });

  it('keeps the same name in different tables apart', () => {
    const text = 'SandboxVars = {\n  A = { Speed = 1 },\n  B = { Speed = 2 },\n}\n';
    expect(set('B.Speed', 9, text).text).toBe(
      'SandboxVars = {\n  A = { Speed = 1 },\n  B = { Speed = 9 },\n}\n',
    );
  });

  it('keeps VERSION as it is when nobody asks for it', () => {
    const result = replaceSandboxValues(SAMPLE, [{ path: 'Zombies', value: 5 }]);
    const version = (text: string) => readSandboxVars(text).find((e) => e.path === 'VERSION');
    expect(version(result.text)).toEqual(version(SAMPLE));
  });
});

describe('replaceSandboxValues: what it refuses', () => {
  it.each([
    ['a double quote', 'a"b'],
    ['a backslash', 'a\\b'],
    ['a line break', 'a\nb'],
    ['a carriage return', 'a\rb'],
    ['a tab', 'a\tb'],
    ['a NUL', 'a\u0000b'],
    ['a line separator', 'a\u2028b'],
    ['a direction mark', 'a\u202Eb'],
    ['a lone surrogate', 'a\uD800b'],
    ['a comment', 'a -- b'],
    ['a long bracket', 'a]]b'],
    ['a text that is too long', 'a'.repeat(201)],
  ])('refuses a text with %s', (_name, value) => {
    expect(codeOf('LootItemRemovalList', value)).toBe('LUA_INVALID_VALUE');
  });

  it('accepts a text with a single dash, a bracket and accents', () => {
    expect(set('LootItemRemovalList', 'a-b [x] ação').applied[0]?.applied).toBe('"a-b [x] ação"');
  });

  it.each([
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['-Infinity', Number.NEGATIVE_INFINITY],
    ['1e21', 1e21],
    ['1e-7', 1e-7],
    ['more than 6 places', 0.1234567],
    ['floating point noise', 0.1 + 0.2],
  ])('refuses %s in a decimal option', (_name, value) => {
    expect(codeOf('FoodLootNew', value)).toBe('LUA_INVALID_VALUE');
  });

  it.each([
    ['a decimal', 1.5],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['1e3 written as a number is fine, 1e21 is not', 1e21],
    ['an unsafe integer', 2 ** 53],
  ])('refuses %s in an integer option', (_name, value) => {
    expect(codeOf('Zombies', value)).toBe('LUA_INVALID_VALUE');
  });

  it('writes 1e3 as 1000 and never as scientific notation', () => {
    expect(set('Zombies', 1e3).applied[0]?.applied).toBe('1000');
    expect(set('FoodLootNew', 1e3).applied[0]?.applied).toBe('1000.0');
  });

  it('refuses a value of the wrong type', () => {
    expect(codeOf('Zombies', '4')).toBe('LUA_TYPE_MISMATCH');
    expect(codeOf('Zombies', true)).toBe('LUA_TYPE_MISMATCH');
    expect(codeOf('ZombieMigrate', 1)).toBe('LUA_TYPE_MISMATCH');
    expect(codeOf('ZombieMigrate', 'true')).toBe('LUA_TYPE_MISMATCH');
    expect(codeOf('LootItemRemovalList', 0)).toBe('LUA_TYPE_MISMATCH');
    expect(codeOf('LootItemRemovalList', false)).toBe('LUA_TYPE_MISMATCH');
  });

  it('refuses what is not a number, a yes-or-no or a text', () => {
    expect(codeOf('Zombies', null)).toBe('LUA_INVALID_VALUE');
    expect(codeOf('Zombies', undefined)).toBe('LUA_INVALID_VALUE');
    expect(codeOf('Zombies', {})).toBe('LUA_INVALID_VALUE');
    expect(codeOf('Zombies', [4])).toBe('LUA_INVALID_VALUE');
  });

  it('refuses a path that is not in the file and never adds one', () => {
    expect(codeOf('Nope', 1)).toBe('LUA_KEY_MISSING');
    expect(codeOf('ZombieConfig.Nope', 1)).toBe('LUA_KEY_MISSING');
    expect(codeOf('Nope.Zombies', 1)).toBe('LUA_KEY_MISSING');
    // A table is not an option.
    expect(codeOf('ZombieConfig', 1)).toBe('LUA_KEY_MISSING');
    expect(codeOf('zombies', 1)).toBe('LUA_KEY_MISSING');
  });

  it('refuses the same path twice, even with the same value', () => {
    const error = failure(() =>
      replaceSandboxValues(SAMPLE, [
        { path: 'Zombies', value: 2 },
        { path: 'Zombies', value: 2 },
      ]),
    );
    expect(error.code).toBe('LUA_KEY_DUPLICATED');
    expect(error.details).toEqual({ key: 'Zombies' });
  });

  it('refuses everything when one of the changes is not valid', () => {
    expect(
      failure(() =>
        replaceSandboxValues(SAMPLE, [
          { path: 'Zombies', value: 2 },
          { path: 'LootItemRemovalList', value: 'a"b' },
        ]),
      ).code,
    ).toBe('LUA_INVALID_VALUE');
  });

  it('puts only the path in the error, never the value or the file', () => {
    const value = 'senha-senha-senha"';
    const error = failure(() => set('LootItemRemovalList', value));
    expect(error.details).toEqual({ key: 'LootItemRemovalList' });
    expect(JSON.stringify({ message: error.message, details: error.details })).not.toContain(
      'senha',
    );
  });

  it('passes on the errors of the reader for a file it cannot read', () => {
    expect(failure(() => replaceSandboxValues('Other = {}', [])).code).toBe('LUA_ROOT_MISSING');
    expect(failure(() => replaceSandboxValues('SandboxVars = {\n  A = 1 .. 2,\n}', [])).code).toBe(
      'LUA_UNSUPPORTED',
    );
  });
});

describe('replaceSandboxValues: the rest of the file stays the same', () => {
  const entries = readSandboxVars(SAMPLE);

  // The place of a value moves when an earlier one gets longer or shorter; nothing else may change.
  const withoutPlace = (entry: (typeof entries)[number]) => ({
    ...entry,
    valueStart: 0,
    valueEnd: 0,
  });

  // A different valid value for each option of the sample.
  function other(entry: (typeof entries)[number]): SandboxChange['value'] {
    if (entry.kind === 'boolean') return !entry.value;
    if (entry.kind === 'string') return `${entry.value}x y`;
    return entry.meta.type === 'decimal' ? entry.value + 0.25 : entry.value + 1;
  }

  it.each(entries.map((entry) => [entry.path, entry] as const))(
    'changing %s leaves every other option, line and comment as they were',
    (path, entry) => {
      const value = other(entry);
      const result = set(path, value);
      const after = readSandboxVars(result.text);

      expect(after).toHaveLength(entries.length);
      after.forEach((item, index) => {
        const old = entries[index];
        expect(item.path).toBe(old?.path);
        expect(item.meta).toEqual(old?.meta);
        if (item.path === path) expect(item.value).toBe(value);
        else expect(withoutPlace(item)).toEqual(withoutPlace(old as typeof item));
      });

      const lines = changedLines(SAMPLE, result.text);
      expect(lines.map(([number]) => number)).toEqual([entry.line]);
    },
  );

  it('undoes any change with the previous literal, byte by byte', () => {
    for (const entry of entries) {
      const done = set(entry.path, other(entry));
      const [item] = done.applied;
      expect(item?.previous).toBe(entry.literal);
      const back = set(entry.path, readValue(item?.previous ?? ''), done.text);
      expect(Buffer.from(back.text)).toEqual(Buffer.from(SAMPLE));
    }
  });

  it('changes all the options at once and reads them back', () => {
    const changes = entries.map((entry) => ({ path: entry.path, value: other(entry) }));
    const result = replaceSandboxValues(SAMPLE, changes);
    const after = readSandboxVars(result.text);
    expect(after.map(({ path, value }) => ({ path, value }))).toEqual(changes);
    expect(after.map((entry) => entry.meta)).toEqual(entries.map((entry) => entry.meta));
  });
});

describe('restoreSandboxLiterals', () => {
  const restore = (restores: { path: string; literal: string }[], text = SAMPLE) =>
    restoreSandboxLiterals(text, restores);

  it('puts back the literal with the same bytes, `1.0` as `1.0`', () => {
    const changed = set('RollsMultiplier', 2.5).text;

    const result = restore([{ path: 'RollsMultiplier', literal: '1.0' }], changed);

    expect(result.text).toBe(SAMPLE);
    expect(result.restored).toEqual(['RollsMultiplier']);
    expect(result.skipped).toEqual([]);
  });

  it('puts back an integer, a yes-or-no and a text, in two tables, byte for byte', () => {
    const changed = replaceSandboxValues(SAMPLE, [
      { path: 'Zombies', value: 2 },
      { path: 'ZombieMigrate', value: false },
      { path: 'ZombieConfig.PopulationPeakDay', value: 90 },
      { path: 'LootItemRemovalList', value: 'Base.Axe' },
    ]).text;
    expect(changed).not.toBe(SAMPLE);

    const result = restore(
      [
        { path: 'Zombies', literal: '4' },
        { path: 'ZombieMigrate', literal: 'true' },
        { path: 'ZombieConfig.PopulationPeakDay', literal: '28' },
        { path: 'LootItemRemovalList', literal: '""' },
      ],
      changed,
    );

    expect(result.text).toBe(SAMPLE);
    expect(result.restored).toHaveLength(4);
  });

  it('leaves the file alone when it already has the literal', () => {
    const result = restore([{ path: 'Zombies', literal: '4' }]);

    expect(result.text).toBe(SAMPLE);
    expect(result.restored).toEqual(['Zombies']);
  });

  it('skips an option that is gone from the file and restores the others', () => {
    const changed = set('Zombies', 2).text;

    const result = restore(
      [
        { path: 'Gone.Option', literal: '1' },
        { path: 'Zombies', literal: '4' },
      ],
      changed,
    );

    expect(result.text).toBe(SAMPLE);
    expect(result.skipped).toEqual([{ path: 'Gone.Option', reason: 'missing' }]);
  });

  it.each([
    ['text that is not a literal', 'abc def'],
    ['two values', '1, Other = 2'],
    ['a comment', '1 -- x'],
    ['spaces around', ' 1'],
    ['nothing', ''],
    ['a text with a break', '"a\\nb"'],
    ['a call', 'os.exit()'],
    ['another type', 'true'],
  ])('skips a literal that the reader does not recognize: %s', (_name, literal) => {
    const changed = set('Zombies', 2).text;

    const result = restore([{ path: 'Zombies', literal }], changed);

    expect(result.text).toBe(changed);
    expect(result.restored).toEqual([]);
    expect(result.skipped).toEqual([{ path: 'Zombies', reason: 'unreadable' }]);
  });

  it('never writes what could change what the file does, even when it is a quoted text', () => {
    const result = restore([{ path: 'LootItemRemovalList', literal: '"a]]b"' }]);

    expect(result.text).toBe(SAMPLE);
    expect(result.skipped).toEqual([{ path: 'LootItemRemovalList', reason: 'unreadable' }]);
  });

  it('refuses the same option twice, and a file that cannot be read', () => {
    expect(
      failure(() =>
        restore([
          { path: 'Zombies', literal: '4' },
          { path: 'Zombies', literal: '3' },
        ]),
      ).code,
    ).toBe('LUA_KEY_DUPLICATED');
    expect(failure(() => restoreSandboxLiterals('SandboxVars = {', [])).code).toBe(
      'LUA_UNEXPECTED_END',
    );
  });
});
