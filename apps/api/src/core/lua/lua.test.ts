import { describe, expect, it } from 'vitest';
import { readLuaSample } from '../../test-support/lua-samples';
import { LuaError, MAX_LUA_BYTES, readSandboxVars, type LuaErrorCode } from './index';

const SAMPLE_TEXT = 'senha-senha-senha';

function failure(action: () => unknown): LuaError {
  try {
    action();
  } catch (error) {
    if (error instanceof LuaError) return error;
    throw error;
  }
  throw new Error('Expected a LuaError');
}

const codeOf = (text: string): LuaErrorCode => failure(() => readSandboxVars(text)).code;

const wrap = (...lines: string[]) => `SandboxVars = {\n${lines.join('\n')}\n}\n`;

const byPath = (text: string) => new Map(readSandboxVars(text).map((entry) => [entry.path, entry]));

describe('readSandboxVars: the sample of the game', () => {
  const text = readLuaSample('sandbox-vars.lua');
  const entries = readSandboxVars(text);
  const entry = (path: string) => entries.find((candidate) => candidate.path === path);

  it('puts the exact literal of every option between valueStart and valueEnd', () => {
    expect(entries).toHaveLength(29);
    for (const item of entries) {
      expect(text.slice(item.valueStart, item.valueEnd)).toBe(item.literal);
      const name = item.path.split('.').pop();
      expect(text.split('\n')[item.line - 1]).toContain(`${name} = ${item.literal},`);
    }
  });

  it('reads the kind and the value of each type', () => {
    expect(entry('VERSION')).toMatchObject({ kind: 'number', value: 6, literal: '6', line: 2 });
    expect(entry('FoodLootNew')).toMatchObject({ kind: 'number', value: 0.8, literal: '0.8' });
    expect(entry('HoursForCorpseRemoval')).toMatchObject({
      kind: 'number',
      value: 216,
      literal: '216.0',
    });
    expect(entry('DaysForRottenFoodRemoval')).toMatchObject({
      kind: 'number',
      value: -1,
      literal: '-1',
    });
    expect(entry('ZombieMigrate')).toMatchObject({ kind: 'boolean', value: true, literal: 'true' });
    expect(entry('PlaceDirtAboveground')).toMatchObject({ kind: 'boolean', value: false });
    expect(entry('LootItemRemovalList')).toMatchObject({
      kind: 'string',
      value: '',
      literal: '""',
    });
  });

  it('names the options of a table with a dot, the ones of a mod included', () => {
    expect(entry('ZombieConfig.PopulationMultiplier')).toMatchObject({
      kind: 'number',
      value: 0.65,
      table: 'ZombieConfig',
    });
    expect(entry('Basement.SpawnFrequency')?.table).toBe('Basement');
    expect(entry('ExampleMod.TankCost')).toMatchObject({ value: 20, table: 'ExampleMod' });
    expect(entry('ExampleMod.EnableExtras')).toMatchObject({ kind: 'boolean', value: true });
    expect(entry('ExampleLib.Label')).toMatchObject({ kind: 'string', value: '' });
    expect(entries.filter((item) => item.table === 'ExampleLib')).toHaveLength(4);
  });

  it('leaves the root options without table and keeps the order of the file', () => {
    expect(entry('Zombies')?.table).toBeUndefined();
    expect(entries.map((item) => item.path).slice(0, 4)).toEqual([
      'VERSION',
      'Zombies',
      'ZombieMigrate',
      'StartYear',
    ]);
    expect(entries.at(-1)?.path).toBe('ExampleLib.Label');
  });

  it('does not take the text of a comment for an option', () => {
    expect(entry('Insane')).toBeUndefined();
    expect(entries.some((item) => item.literal.includes('Default'))).toBe(false);
  });
});

describe('readSandboxVars: formats of the file', () => {
  const names = ['lf', 'crlf', 'mixed-eol', 'bom', 'no-final-break'];

  it.each(names)('reads synthetic.%s.lua with the same options and exact positions', (name) => {
    const text = readLuaSample(`synthetic.${name}.lua`);
    const entries = readSandboxVars(text);

    expect(entries.map((item) => [item.path, item.literal])).toEqual([
      ['VERSION', '6'],
      ['Zombies', '4'],
      ['FoodLootNew', '0.8'],
      ['ZombieConfig.PopulationMultiplier', '0.65'],
    ]);
    for (const item of entries)
      expect(text.slice(item.valueStart, item.valueEnd)).toBe(item.literal);
  });

  it('counts the lines the same way with CRLF, LF and a lone CR', () => {
    const lines = (name: string) => readSandboxVars(readLuaSample(name)).map((item) => item.line);

    expect(lines('synthetic.lf.lua')).toEqual([2, 3, 4, 6]);
    expect(lines('synthetic.crlf.lua')).toEqual([2, 3, 4, 6]);
    expect(lines('synthetic.mixed-eol.lua')).toEqual([2, 3, 4, 6]);
  });

  it('counts the BOM in the positions', () => {
    const bom = readSandboxVars(readLuaSample('synthetic.bom.lua'));
    const lf = readSandboxVars(readLuaSample('synthetic.lf.lua'));

    expect(bom.map((item) => item.valueStart - 1)).toEqual(lf.map((item) => item.valueStart));
  });

  it('reads the tricky file: dashes in text, escapes, no last comma and extra commas', () => {
    const text = readLuaSample('synthetic.tricky.lua');
    const entries = byPath(text);

    expect(entries.get('Label')).toMatchObject({ value: 'a -- b', literal: '"a -- b"', line: 4 });
    expect(entries.get('Escaped')).toMatchObject({
      value: 'say "hi" \\ -- there',
      literal: '"say \\"hi\\" \\\\ -- there"',
    });
    expect(entries.get('Single')).toMatchObject({ value: "it's", literal: "'it\\'s'" });
    expect(entries.get('Extra')?.value).toBe(1);
    expect(entries.get('Mod.Flag')).toMatchObject({ kind: 'boolean', value: true, table: 'Mod' });
    for (const item of entries.values()) {
      expect(text.slice(item.valueStart, item.valueEnd)).toBe(item.literal);
    }
  });

  it('accepts comments and blank space anywhere between the tokens', () => {
    const text =
      'SandboxVars -- a\n=\n{ -- b\n  A --[ not a block\n = -- c\n 1 -- d\n , B = 2 }  -- e\n';

    expect(readSandboxVars(text).map((item) => [item.path, item.value, item.line])).toEqual([
      ['A', 1, 4],
      ['B', 2, 7],
    ]);
  });

  it('reads an empty block and an empty table', () => {
    expect(readSandboxVars('SandboxVars = {}')).toEqual([]);
    expect(readSandboxVars(wrap('Empty = {},'))).toEqual([]);
  });

  it('keeps the same literal for numbers with a sign and decimals', () => {
    const entries = byPath(wrap('A = -0.50,', 'B = 007,', 'C = 10.0,', 'D = -12,'));

    expect([...entries.values()].map((item) => [item.literal, item.value])).toEqual([
      ['-0.50', -0.5],
      ['007', 7],
      ['10.0', 10],
      ['-12', -12],
    ]);
  });
});

describe('readSandboxVars: what it refuses', () => {
  it.each([
    ['a function call as a value', wrap('A = os.execute("x"),'), 2],
    ['a call as a statement', wrap('os.execute("x")'), 2],
    ['a concatenation', wrap('A = "a" .. "b",'), 2],
    ['a long string', wrap('A = [[abc]],'), 2],
    ['nil', wrap('A = nil,'), 2],
    ['a hexadecimal number', wrap('A = 0x10,'), 2],
    ['a number with an exponent', wrap('A = 1e3,'), 2],
    ['a number that ends with a dot', wrap('A = 1.,'), 2],
    ['an operation', wrap('A = 1 + 2,'), 2],
    ['a name as a value', wrap('A = B,'), 2],
    ['a key in brackets', wrap('["A"] = 1,'), 2],
    ['a value without a key', wrap('1,'), 2],
    ['a missing equal sign', wrap('A 1,'), 2],
    ['a missing comma', wrap('A = 1', 'B = 2'), 3],
    ['a block comment', wrap('A = 1,', '--[[ nothing ]]'), 3],
    ['a block comment with levels', wrap('--[==[ nothing ]==]', 'A = 1,'), 2],
    ['an escape that is not known', wrap('A = "\\x41",'), 2],
    ['a line break inside a string', wrap('A = "abc', 'B = 1,'), 2],
    ['code after the block', 'SandboxVars = {\n}\nos.execute("x")\n', 3],
    ['a second block', 'SandboxVars = {\n}\nSandboxVars = {\n}\n', 3],
  ] as const)('refuses %s as LUA_UNSUPPORTED with the line', (_name, text, line) => {
    const error = failure(() => readSandboxVars(text));

    expect(error.code).toBe('LUA_UNSUPPORTED');
    expect(error.details.line).toBe(line);
  });

  it('refuses a table inside a table of a table', () => {
    const error = failure(() =>
      readSandboxVars(wrap('Mod = {', 'Inner = {', 'A = 1,', '},', '},')),
    );

    expect(error.code).toBe('LUA_TOO_DEEP');
    expect(error.details).toEqual({ key: 'Mod.Inner', line: 3 });
  });

  it('refuses a repeated key in the same table, with the line of the second one', () => {
    const error = failure(() => readSandboxVars(wrap('A = 1,', 'B = 2,', 'A = 3,')));

    expect(error.code).toBe('LUA_KEY_DUPLICATED');
    expect(error.details).toEqual({ key: 'A', line: 4 });
  });

  it('refuses a repeated key inside a table and a repeated table', () => {
    const inside = failure(() => readSandboxVars(wrap('T = {', 'A = 1,', 'A = 2,', '},')));
    const table = failure(() => readSandboxVars(wrap('T = {},', 'T = {},')));

    expect(inside.details).toEqual({ key: 'T.A', line: 4 });
    expect(table.code).toBe('LUA_KEY_DUPLICATED');
  });

  it('accepts the same key in two different tables and in the root', () => {
    const entries = readSandboxVars(
      wrap('A = 1,', 'T = {', 'A = 2,', '},', 'U = {', 'A = 3,', '},'),
    );

    expect(entries.map((item) => item.path)).toEqual(['A', 'T.A', 'U.A']);
  });

  it.each([
    ['an empty file', ''],
    ['only comments', '-- nothing\n'],
    ['another name', 'Other = {\n}\n'],
    ['code before the block', 'os.execute("x")\nSandboxVars = {\n}\n'],
    ['a value instead of the block', 'SandboxVars = 1\n'],
    ['no equal sign', 'SandboxVars {\n}\n'],
    ['a name that only starts like it', 'SandboxVarsX = {\n}\n'],
  ])('refuses %s as LUA_ROOT_MISSING', (_name, text) => {
    expect(codeOf(text)).toBe('LUA_ROOT_MISSING');
  });

  it.each([
    ['the block not closed', 'SandboxVars = {\n    A = 1,\n'],
    ['a table not closed', wrap('T = {', 'A = 1,').replace(/\}\n$/, '')],
    ['after the block name', 'SandboxVars'],
    ['after the equal sign', 'SandboxVars ='],
    ['after the opening brace', 'SandboxVars = {'],
    ['after a key', 'SandboxVars = {\n    A'],
    ['after the equal sign of a key', 'SandboxVars = {\n    A ='],
    ['in the middle of a number', 'SandboxVars = {\n    A = 12'],
    ['in the middle of a string', 'SandboxVars = {\n    A = "abc'],
    ['after a backslash', 'SandboxVars = {\n    A = "abc\\'],
    ['in the middle of a word', 'SandboxVars = {\n    A = tru'],
    ['after a value of a table', 'SandboxVars = {\n    T = {\n        A = 1,\n    },'],
  ])('refuses a file cut %s as LUA_UNEXPECTED_END', (_name, text) => {
    expect(codeOf(text)).toBe('LUA_UNEXPECTED_END');
  });

  it('refuses a truncated sample of the game', () => {
    const text = readLuaSample('sandbox-vars.lua');

    for (const size of [10, 200, 900, text.length - 3]) {
      expect(codeOf(text.slice(0, size))).toMatch(/^LUA_(UNEXPECTED_END|ROOT_MISSING)$/);
    }
  });

  it('refuses a file over the limit and reads one just under it', () => {
    const big = (bytes: number) => `SandboxVars = {\n${'-- x\n'.repeat(Math.floor(bytes / 5))}}\n`;

    expect(codeOf(big(MAX_LUA_BYTES + 10))).toBe('LUA_TOO_LARGE');
    expect(readSandboxVars(big(MAX_LUA_BYTES - 100))).toEqual([]);
    expect(codeOf(`SandboxVars = {\n${'é'.repeat(MAX_LUA_BYTES / 2)}\n}\n`)).toBe('LUA_TOO_LARGE');
  });
});

describe('readSandboxVars: what the errors say', () => {
  const texts = [
    wrap(`Password = os.execute("${SAMPLE_TEXT}"),`),
    wrap(`A = "${SAMPLE_TEXT}" .. "x",`),
    wrap(`A = "${SAMPLE_TEXT}",`, `A = "${SAMPLE_TEXT}",`),
    wrap(`A = 0x${SAMPLE_TEXT},`),
    wrap(`${SAMPLE_TEXT}("x")`),
    wrap(`A = "${SAMPLE_TEXT}`),
    wrap(`A = [[${SAMPLE_TEXT}]],`),
    `SandboxVars = {\n  A = "${SAMPLE_TEXT}",\n  B = {\n    C = {\n      D = "${SAMPLE_TEXT}",\n`,
    `${SAMPLE_TEXT} = 1\n`,
    `SandboxVars = {\n}\n${SAMPLE_TEXT}\n`,
  ];

  it.each(texts.map((text, index) => [index, text] as const))(
    'never repeats the value of the file (case %i)',
    (_index, text) => {
      const error = failure(() => readSandboxVars(text));

      expect(JSON.stringify([error.message, error.details])).not.toContain(SAMPLE_TEXT);
      expect(error.stack ?? '').not.toContain(SAMPLE_TEXT);
    },
  );

  it('gives only the name of the key and the line', () => {
    const error = failure(() => readSandboxVars(wrap('T = {', 'A = 1 + 2,', '},')));

    expect(error.code).toBe('LUA_UNSUPPORTED');
    expect(error.details).toEqual({ key: 'T.A', line: 3 });
    expect(error.name).toBe('LuaError');
  });
});

describe('readSandboxVars: the comment of each option', () => {
  const text = readLuaSample('sandbox-vars.lua');
  const entries = readSandboxVars(text);
  const meta = (path: string) => entries.find((item) => item.path === path)?.meta;

  it('gives the list, the default and the description of a list option', () => {
    const zombies = meta('Zombies');

    expect(zombies?.description).toBe(
      'Changing this also sets the "Population Multiplier" in Advanced Zombie Options.',
    );
    expect(zombies?.choices).toHaveLength(6);
    expect(zombies?.choices?.[3]).toEqual({ value: 4, text: 'Normal' });
    expect(zombies?.default).toBe(4);
    expect(zombies).not.toHaveProperty('min');
    expect(zombies?.type).toBe('integer');
  });

  it('gives the limits and the default of an integer and of a decimal', () => {
    expect(meta('WaterShutModifier')).toMatchObject({ min: -1, max: 2147483647, default: 14 });
    expect(meta('WaterShutModifier')?.type).toBe('integer');
    expect(meta('FoodLootNew')).toMatchObject({
      description: 'Any food that can rot or spoil.',
      min: 0,
      max: 4,
      default: 0.8,
      type: 'decimal',
    });
    expect(meta('FoodLootNew')).not.toHaveProperty('choices');
  });

  it('keeps a decimal option as decimal when the file has it written as an integer', () => {
    const edited = text.replace('FoodLootNew = 0.8,', 'FoodLootNew = 1,');

    expect(readSandboxVars(edited).find((item) => item.path === 'FoodLootNew')?.meta.type).toBe(
      'decimal',
    );
  });

  it('gives a comment that is only the limits and the one that is a boolean', () => {
    expect(meta('ZombieLore.DoorOpeningPercentage')).toMatchObject({
      description: '',
      min: 0,
      max: 100,
      default: 0,
    });
    expect(meta('ZombieMigrate')).toEqual({
      description: 'Zombie allowed to migrate to empty cells.',
      warnings: [],
      type: 'boolean',
    });
  });

  it('collapses the double space of a description', () => {
    expect(meta('TrafficJam')?.description).toBe(
      'If traffic jams consisting of wrecked cars will appear on main roads.',
    );
  });

  it('recognizes each of the three warnings in its own option', () => {
    expect(meta('GeneratorSpawning')?.warnings).toEqual([
      { code: 'LABEL_NOT_RECOMMENDED', choice: 1 },
    ]);
    expect(meta('GeneratorSpawning')?.choices?.[0]).toEqual({ value: 1, text: 'None' });
    expect(meta('PlaceDirtAboveground')?.warnings).toEqual([
      {
        code: 'TEXT_DO_NOT_CHANGE',
        text: 'It is recommended that you DO NOT change this. Changing this can result in performance issues.',
      },
    ]);
    expect(meta('PlaceDirtAboveground')?.description).toBe(
      'When enabled, dirt can be placed, and farming performed on other than the ground level.',
    );
    expect(meta('ZombieConfig.ZombiesCountBeforeDelete')?.warnings).toEqual([
      { code: 'KEEP_DEFAULT' },
    ]);
  });

  it('joins two warnings of RollsMultiplier without repeating one', () => {
    expect(meta('RollsMultiplier')?.warnings.map((warning) => warning.code)).toEqual([
      'TEXT_DO_NOT_CHANGE',
      'KEEP_DEFAULT',
    ]);
    expect(meta('RollsMultiplier')).toMatchObject({ min: 0.1, max: 100, default: 1 });
  });

  it('takes the formatting tags out of every description', () => {
    for (const item of entries) {
      expect(item.meta.description).not.toMatch(/<[A-Z]/);
      expect(item.meta.description).not.toContain('[!]');
    }
  });

  it('deduces the type of an option without comment from its value', () => {
    expect(meta('VERSION')).toEqual({ description: '', warnings: [], type: 'integer' });
    expect(meta('StartYear')).toEqual({ description: '', warnings: [], type: 'integer' });
    expect(meta('ExampleLib.Quantity')).toEqual({ description: '', warnings: [], type: 'integer' });
    expect(meta('ExampleLib.Factor')).toEqual({ description: '', warnings: [], type: 'decimal' });
    expect(meta('ExampleLib.Enabled')).toEqual({ description: '', warnings: [], type: 'boolean' });
    expect(meta('ExampleLib.Label')).toEqual({ description: '', warnings: [], type: 'text' });
  });

  it('takes the limits of a mod option that has a comment and no description', () => {
    expect(meta('ExampleMod.TankCost')).toMatchObject({
      description: '',
      min: 1,
      max: 100,
      default: 20,
    });
    expect(meta('ExampleMod.RecoveryLevel')).toMatchObject({ min: -1, max: 100, default: -1 });
    expect(meta('ExampleMod.EnableExtras')?.description).toBe('');
  });

  it('gives the first option of a table the comment right above it, not the one of the table', () => {
    const first = readSandboxVars(
      wrap('-- Of the table.', 'T = {', '    -- Of the first.', '    A = 1,', '    B = 2,', '},'),
    );

    expect(first.map((item) => item.meta.description)).toEqual(['Of the first.', '']);
  });
});

describe('readSandboxVars: where the comment of an option starts and ends', () => {
  const descriptions = (source: string) =>
    readSandboxVars(source).map((item) => item.meta.description);

  it('does not let the comment of an option leak to the next one', () => {
    expect(descriptions(wrap('-- One.', 'A = 1,', 'B = 2,', '-- Three.', 'C = 3,'))).toEqual([
      'One.',
      '',
      'Three.',
    ]);
  });

  it('stops at a blank line: only the lines right above the option count', () => {
    const source = wrap('-- Far away.', '', '-- Min: 0 Max: 9 Default: 1', 'A = 1,', '', 'B = 2,');
    const [first, second] = readSandboxVars(source);

    expect(first?.meta).toMatchObject({ description: '', min: 0, max: 9, default: 1 });
    expect(second?.meta.description).toBe('');
  });

  it('gives the comment to the key that starts the line, not to the second one of the line', () => {
    expect(descriptions(wrap('-- Of A.', 'A = 1, B = 2,'))).toEqual(['Of A.', '']);
  });

  it('reads the same with LF, CRLF, CR and a BOM', () => {
    const base = wrap('-- Text. Min: 0 Max: 9 Default: 1', 'A = 1,');
    const variants = [
      base,
      base.replaceAll('\n', '\r\n'),
      base.replaceAll('\n', '\r'),
      `\uFEFF${base}`,
    ];

    for (const variant of variants) {
      expect(readSandboxVars(variant)[0]?.meta).toMatchObject({
        description: 'Text.',
        min: 0,
        max: 9,
        default: 1,
      });
    }
  });

  it('reads a comment on the first line after the root', () => {
    expect(descriptions('SandboxVars = {\n-- First.\nA = 1,\n}\n')).toEqual(['First.']);
  });

  it('ignores a comment line that it does not understand, without changing the value read', () => {
    const odd = wrap('-- ?? 1 = 2 = 3 <NEW:tag> @@ since v99', 'A = 7,');
    const [entry] = readSandboxVars(odd);

    expect(entry).toMatchObject({ value: 7, literal: '7', path: 'A' });
    expect(odd.slice(entry?.valueStart, entry?.valueEnd)).toBe('7');
  });

  it('keeps </script> and control characters of a comment as plain text', () => {
    const [entry] = readSandboxVars(wrap('-- </script> \u0001 ok', 'A = 1,'));

    expect(entry?.meta.description).toBe('</script> \u0001 ok');
  });
});
