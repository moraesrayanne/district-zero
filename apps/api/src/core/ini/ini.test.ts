import { describe, expect, it } from 'vitest';
import { readIniSample, readIniSampleBytes } from '../../test-support/ini-samples';
import { IniError, MAX_INI_BYTES, readModLines, replaceModLines, type IniErrorCode } from './index';

const SECRET = 'valor-sintetico-123';

const bytesOf = readIniSampleBytes;
const textOf = readIniSample;

function failure(action: () => unknown): IniError {
  try {
    action();
  } catch (error) {
    if (error instanceof IniError) return error;
    throw error;
  }
  throw new Error('Expected an IniError');
}

const codeOf = (action: () => unknown): IniErrorCode => failure(action).code;

const SYNTHETIC = [
  'synthetic.lf.ini',
  'synthetic.crlf.ini',
  'synthetic.mixed-eol.ini',
  'synthetic.bom.ini',
  'synthetic.no-final-break.ini',
  'synthetic.prefixed.ini',
];

describe('readModLines', () => {
  it('reads the three lists of the sample of the real server', () => {
    const lines = readModLines(textOf('district.ini'));

    expect(lines.mods).toHaveLength(13);
    expect(lines.mods[0]).toBe('PROJECTRVInterior42');
    expect(lines.workshopItems).toHaveLength(12);
    expect(lines.workshopItems.every((id) => /^\d+$/.test(id))).toBe(true);
    expect(lines.map).toEqual(['map_distanciado', 'Muldraugh, KY']);
  });

  it.each(SYNTHETIC)('reads %s', (name) => {
    expect(readModLines(textOf(name))).toEqual({
      mods: ['exampleModA', 'exampleModB'],
      workshopItems: ['1111111111', '2222222222'],
      map: ['example_map', 'Muldraugh, KY'],
    });
  });

  it('leaves the prefix of the Build 42 out of the ids of Mods=, and only there', () => {
    const text = 'Mods=\\idA;\\idB\nWorkshopItems=1\nMap=\\folder\n';

    expect(readModLines(text)).toEqual({
      mods: ['idA', 'idB'],
      workshopItems: ['1'],
      map: ['\\folder'],
    });
  });

  it('gives an empty list for an empty line, and drops the empty items a `;` at the end leaves', () => {
    const text = 'Mods=\nWorkshopItems=1;2;\nMap=;a;;b;\n';

    expect(readModLines(text)).toEqual({ mods: [], workshopItems: ['1', '2'], map: ['a', 'b'] });
  });

  it('only takes a key that starts the line, with the case the game writes', () => {
    const text =
      '# Mods=commented\n Mods=indented\nmods=lower\nMods=real\nWorkshopItems=1\nMap=m\n';

    expect(readModLines(text).mods).toEqual(['real']);
  });

  it('refuses a file without one of the lines, and names the key', () => {
    const error = failure(() => readModLines(textOf('synthetic.missing-key.ini')));

    expect(error.code).toBe('INI_KEY_MISSING');
    expect(error.details).toEqual({ key: 'WorkshopItems' });
    expect(error.message).toContain('WorkshopItems');
  });

  it('refuses a file with a line twice, and says which line is the second one', () => {
    const error = failure(() => readModLines(textOf('synthetic.duplicated-key.ini')));

    expect(error.code).toBe('INI_KEY_DUPLICATED');
    expect(error.details).toEqual({ key: 'Mods', line: 10 });
  });

  it('refuses a text above 1 MB, and takes one right at the limit', () => {
    const filler = `# ${'x'.repeat(MAX_INI_BYTES)}\n`;
    const base = 'Mods=a\nWorkshopItems=1\nMap=m\n';

    expect(codeOf(() => readModLines(base + filler))).toBe('INI_TOO_LARGE');
    const header = new TextEncoder().encode(`${base}# `).length;
    const atLimit = `${base}# ${'x'.repeat(MAX_INI_BYTES - header)}`;
    expect(new TextEncoder().encode(atLimit).length).toBe(MAX_INI_BYTES);
    expect(readModLines(atLimit).mods).toEqual(['a']);
  });

  it('counts the bytes of the text, not its characters', () => {
    const base = 'Mods=a\nWorkshopItems=1\nMap=m\n# ';
    const wide = '\u20ac'.repeat(Math.ceil((MAX_INI_BYTES - base.length) / 3) + 1);

    expect(codeOf(() => readModLines(base + wide))).toBe('INI_TOO_LARGE');
  });
});

describe('replaceModLines: the rest of the file stays', () => {
  it.each([...SYNTHETIC, 'district.ini'])(
    'gives back %s byte by byte when the lists read are put back',
    (name) => {
      const text = textOf(name);

      const result = replaceModLines(text, readModLines(text));

      expect(Buffer.from(result)).toEqual(bytesOf(name));
    },
  );

  it('gives back the same text when nothing is given, or when the same lists are', () => {
    const text = textOf('synthetic.lf.ini');

    expect(replaceModLines(text, {})).toBe(text);
    expect(replaceModLines(text, { mods: ['exampleModA', 'exampleModB'] })).toBe(text);
  });

  it('keeps the bytes of a line whose list did not change, spaces and `;` at the end included', () => {
    const text = 'Mods=a;b;  \nWorkshopItems=1;;2;\nMap=m\n';

    const result = replaceModLines(text, { mods: ['a', 'b', '  '], workshopItems: ['1', '2'] });

    expect(result.split('\n')[1]).toBe('WorkshopItems=1;;2;');
  });

  it('changes only the three lines, and every other line stays as it was', () => {
    const text = textOf('district.ini');
    const before = text.split('\n');

    const result = replaceModLines(text, {
      mods: ['modOne', 'modTwo'],
      workshopItems: ['1111111111'],
      map: ['example_map', 'Muldraugh, KY'],
    });

    const after = result.split('\n');
    expect(after).toHaveLength(before.length);
    const changed = before.flatMap((line, index) => (line === after[index] ? [] : [index]));
    expect(changed.map((index) => before[index]?.split('=')[0])).toEqual([
      'Mods',
      'Map',
      'WorkshopItems',
    ]);
    expect(after[changed[0] as number]).toBe('Mods=modOne;modTwo');
  });

  it('changes just one list when only one is given', () => {
    const text = textOf('synthetic.lf.ini');

    const result = replaceModLines(text, { mods: ['exampleModA', 'exampleModB', 'exampleModC'] });

    const before = text.split('\n');
    const after = result.split('\n');
    const changed = before.flatMap((line, index) => (line === after[index] ? [] : [index]));
    expect(changed).toHaveLength(1);
    expect(after[changed[0] as number]).toBe('Mods=exampleModA;exampleModB;exampleModC');
  });

  it('writes an empty list as the key and the `=`', () => {
    const result = replaceModLines('Mods=a\nWorkshopItems=1\nMap=m\n', { mods: [] });

    expect(result).toBe('Mods=\nWorkshopItems=1\nMap=m\n');
  });

  it.each([
    ['synthetic.lf.ini', '\n'],
    ['synthetic.crlf.ini', '\r\n'],
    ['synthetic.no-final-break.ini', '\n'],
  ])('keeps the line breaks of %s', (name, separator) => {
    const result = replaceModLines(textOf(name), {
      mods: ['changed'],
      workshopItems: ['3'],
      map: ['other_map'],
    });

    const expected = textOf(name)
      .replace('exampleModA;exampleModB', 'changed')
      .replace('1111111111;2222222222', '3')
      .replace('example_map;Muldraugh, KY', 'other_map');
    expect(result).toBe(expected);
    expect(result.split(separator)).toHaveLength(expected.split(separator).length);
    expect(result.endsWith(separator)).toBe(textOf(name).endsWith(separator));
  });

  it('keeps each line break of a file that mixes them', () => {
    const text = textOf('synthetic.mixed-eol.ini');

    const result = replaceModLines(text, { mods: ['changed'] });

    expect(result).toBe(text.replace('exampleModA;exampleModB', 'changed'));
    expect(result.match(/\r\n/g)).toHaveLength(text.match(/\r\n/g)?.length ?? -1);
  });

  it('keeps the BOM, also when the first line is the one that changes', () => {
    const bom = textOf('synthetic.bom.ini');
    expect(bom.startsWith('\uFEFF')).toBe(true);

    expect(replaceModLines(bom, { mods: ['x'] }).startsWith('\uFEFF# Synthetic')).toBe(true);

    const first = '\uFEFFMods=a\nWorkshopItems=1\nMap=m\n';
    expect(readModLines(first).mods).toEqual(['a']);
    expect(replaceModLines(first, { mods: ['b', 'c'] })).toBe(
      '\uFEFFMods=b;c\nWorkshopItems=1\nMap=m\n',
    );
  });

  it('treats a lone CR as a line break and keeps it', () => {
    const text = 'PVP=true\rMods=a\rWorkshopItems=1\rMap=m\r';

    expect(replaceModLines(text, { mods: ['b'] })).toBe(
      'PVP=true\rMods=b\rWorkshopItems=1\rMap=m\r',
    );
  });

  it('handles a file with nothing after the last key, and one that is all in one line', () => {
    expect(replaceModLines('Mods=a\nWorkshopItems=1\nMap=m', { map: ['n'] })).toBe(
      'Mods=a\nWorkshopItems=1\nMap=n',
    );
  });

  it('never changes ResetID, ServerPlayerID or any other key', () => {
    const text = textOf('synthetic.lf.ini');

    const result = replaceModLines(text, {
      mods: ['a'],
      workshopItems: ['9'],
      map: ['z'],
    });

    for (const key of ['ResetID=111111111', 'ServerPlayerID=222222222', 'PVP=true', 'Password=']) {
      expect(result).toContain(key);
    }
    expect(result.split('\n').filter((line) => line.startsWith('ResetID='))).toEqual([
      'ResetID=111111111',
    ]);
  });
});

describe('replaceModLines: the prefix of the Build 42', () => {
  it('puts the prefix back when the line already uses it', () => {
    const text = textOf('synthetic.prefixed.ini');

    const result = replaceModLines(text, { mods: ['exampleModA', 'exampleModC'] });

    expect(result).toContain('Mods=\\exampleModA;\\exampleModC\n');
  });

  it('does not add the prefix to a line that has none', () => {
    const result = replaceModLines(textOf('synthetic.lf.ini'), { mods: ['a', 'b', 'c'] });

    expect(result).toContain('Mods=a;b;c\n');
  });

  it('does not add it to a line with only some prefixed items, nor to an empty one', () => {
    const mixed = replaceModLines('Mods=\\a;b\nWorkshopItems=1\nMap=m\n', { mods: ['x'] });
    const empty = replaceModLines('Mods=\nWorkshopItems=1\nMap=m\n', { mods: ['x'] });

    expect(mixed).toContain('Mods=x\n');
    expect(empty).toContain('Mods=x\n');
  });

  it('takes the same lists whether the line has the prefix or not, so nothing changes', () => {
    const text = textOf('synthetic.prefixed.ini');

    expect(replaceModLines(text, { mods: ['exampleModA', 'exampleModB'] })).toBe(text);
  });

  it('refuses an id that already carries the prefix: the writer is the one that adds it', () => {
    expect(codeOf(() => replaceModLines(textOf('synthetic.prefixed.ini'), { mods: ['\\a'] }))).toBe(
      'INI_INVALID_VALUE',
    );
  });
});

describe('replaceModLines: what is refused before any text is made', () => {
  const text = textOf('synthetic.lf.ini');

  it.each([
    ['a line break', 'bad\nPassword=x'],
    ['a carriage return', 'bad\rPassword=x'],
    ['a `;`', 'a;b'],
    ['an `=`', 'a=b'],
    ['a tab', 'a\tb'],
    ['a null character', 'a\u0000b'],
    ['a Unicode line separator', 'a\u2028b'],
    ['an empty item', ''],
    ['a space around the id', ' a'],
  ])('refuses a Mod ID with %s', (_name, item) => {
    expect(codeOf(() => replaceModLines(text, { mods: ['ok', item] }))).toBe('INI_INVALID_VALUE');
  });

  it.each(['a\nb', 'a;b', 'a=b'])('refuses a map name like %j', (item) => {
    expect(codeOf(() => replaceModLines(text, { map: [item] }))).toBe('INI_INVALID_VALUE');
  });

  it('takes a map name with a space and a comma', () => {
    expect(replaceModLines(text, { map: ['example_map', 'Muldraugh, KY'] })).toBe(text);
  });

  it.each(['12a', 'abc', '', ' 1', '1 ', '-1', '1.5', '123456789012345678901', '１２３'])(
    'refuses the Workshop ID %j',
    (id) => {
      expect(codeOf(() => replaceModLines(text, { workshopItems: [id] }))).toBe(
        'INI_INVALID_VALUE',
      );
    },
  );

  it('takes a Workshop ID of up to 20 digits', () => {
    const id = '12345678901234567890';

    expect(replaceModLines(text, { workshopItems: [id] })).toContain(`WorkshopItems=${id}\n`);
  });

  it('says the key, the line and the position of the item, never its content', () => {
    const error = failure(() => replaceModLines(text, { mods: ['fine', `bad;${SECRET}`] }));

    expect(error.details).toEqual({ key: 'Mods', line: 4, item: 2 });
    expect(error.message).toBe('Item 2 of Mods= is not valid');
  });

  it('refuses all of it when one of the lists is wrong', () => {
    expect(
      codeOf(() => replaceModLines(text, { mods: ['fine'], workshopItems: ['not-a-number'] })),
    ).toBe('INI_INVALID_VALUE');
  });

  it('refuses to change a key the file does not have, and never adds a line', () => {
    const missing = textOf('synthetic.missing-key.ini');

    expect(codeOf(() => replaceModLines(missing, { workshopItems: ['1'] }))).toBe(
      'INI_KEY_MISSING',
    );
    expect(replaceModLines(missing, { mods: ['x'] })).not.toContain('WorkshopItems');
  });

  it('refuses to change a key that is twice in the file', () => {
    const duplicated = textOf('synthetic.duplicated-key.ini');

    expect(codeOf(() => replaceModLines(duplicated, { mods: ['x'] }))).toBe('INI_KEY_DUPLICATED');
  });

  it('refuses a text above 1 MB', () => {
    const big = `${text}# ${'x'.repeat(MAX_INI_BYTES)}\n`;

    expect(codeOf(() => replaceModLines(big, { mods: ['x'] }))).toBe('INI_TOO_LARGE');
  });
});

describe('what the functions leave out', () => {
  it('never returns the value of another key, in a result or in an error', () => {
    const text = textOf('synthetic.lf.ini');
    expect(text).toContain(SECRET);

    const read = JSON.stringify(readModLines(text));
    const replaced = replaceModLines(text, { mods: ['a'] });
    const errors = [
      () => readModLines(textOf('synthetic.missing-key.ini')),
      () => readModLines(textOf('synthetic.duplicated-key.ini')),
      () => replaceModLines(text, { mods: [`a=${SECRET}`] }),
      () => replaceModLines(text, { workshopItems: [SECRET] }),
      () => replaceModLines(`${text}# ${'x'.repeat(MAX_INI_BYTES)}`, {}),
    ].map(failure);

    expect(read).not.toContain(SECRET);
    // The line of the secret is in the text because nothing touches it; no error carries it.
    expect(replaced).toContain(SECRET);
    for (const error of errors) {
      expect(`${error.message} ${JSON.stringify(error.details)} ${error.stack}`).not.toContain(
        SECRET,
      );
    }
  });
});
