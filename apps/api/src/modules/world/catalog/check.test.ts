import { describe, expect, it } from 'vitest';
import { LuaError } from '../../../core/lua';
import { readLuaSample } from '../../../test-support/lua-samples';
import {
  compareWithFile,
  createCatalog,
  formatReport,
  reportFor,
  type CatalogEntry,
} from './index';
import { readSandboxVars } from '../../../core/lua';

const SAMPLE = readLuaSample('sandbox-vars.lua');

const entry = (key: string, extra: Partial<CatalogEntry> = {}): CatalogEntry => ({
  key,
  category: 'zombie-population',
  name: key,
  help: 'Ajuda.',
  ...extra,
});

describe('compareWithFile', () => {
  const entries = readSandboxVars(SAMPLE);

  it('lists every key of the file when the catalog is empty', () => {
    const report = compareWithFile(entries, createCatalog([]));
    expect(report.notInCatalog).toEqual(entries.map((item) => item.path));
    expect(report.notInFile).toEqual([]);
    expect(report.untranslated).toEqual([]);
  });

  it('lists the keys of the catalog that the file does not have', () => {
    const report = compareWithFile(entries, createCatalog([entry('Zombies'), entry('Removed')]));
    expect(report.notInFile).toEqual(['Removed']);
    expect(report.notInCatalog).not.toContain('Zombies');
  });

  it('lists the numbers of a list that the catalog does not translate', () => {
    // Zombies is a list of 6 in the file (Insane to None).
    const none = compareWithFile(entries, createCatalog([entry('Zombies')]));
    expect(none.untranslated).toEqual([{ key: 'Zombies', numbers: [1, 2, 3, 4, 5, 6] }]);

    const part = compareWithFile(
      entries,
      createCatalog([entry('Zombies', { labels: { 1: 'Insano', 2: 'Muito alta', 4: 'Normal' } })]),
    );
    expect(part.untranslated).toEqual([{ key: 'Zombies', numbers: [3, 5, 6] }]);

    const all = compareWithFile(
      entries,
      createCatalog([entry('Zombies', { list: 'quantityFeminine' })]),
    );
    expect(all.untranslated).toEqual([]);
  });
});

describe('reportFor', () => {
  it('prints names of keys and numbers of lists, and never a value of the file', () => {
    const text = SAMPLE.replace(
      'LootItemRemovalList = ""',
      'LootItemRemovalList = "senha-senha-senha"',
    )
      .replace('StartYear = 1,', 'StartYear = 7654321,')
      .replace('FoodLootNew = 0.8,', 'FoodLootNew = 3.14159,');

    const report = reportFor(text, createCatalog([entry('Zombies')]));

    expect(report).toContain('Chaves do arquivo sem entrada no catálogo (28)');
    expect(report).toContain('  LootItemRemovalList\n');
    expect(report).toContain('Zombies: 1, 2, 3, 4, 5, 6');
    for (const value of ['senha-senha-senha', '7654321', '3.14159']) {
      expect(report).not.toContain(value);
    }
  });

  it('writes the three sections, even when they are empty', () => {
    expect(formatReport({ notInCatalog: [], notInFile: [], untranslated: [] })).toBe(
      [
        'Chaves do arquivo sem entrada no catálogo (0)',
        '',
        'Chaves do catálogo que o arquivo não tem (0)',
        '',
        'Listas com números sem rótulo em português (0)',
        '',
      ].join('\n'),
    );
  });

  it('passes on the error of a file it cannot read, without the content', () => {
    expect(() => reportFor('Other = {}')).toThrow(LuaError);
  });
});
