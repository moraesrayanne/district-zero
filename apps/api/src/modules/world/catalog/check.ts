import { type LuaEntry, readSandboxVars } from '../../../core/lua';
import { catalog as defaultCatalog, labelsOf, type Catalog } from './lookup';

export interface CatalogReport {
  // Keys of the file that the catalog does not describe.
  notInCatalog: string[];
  // Keys of the catalog that the file does not have (an option that the game removed).
  notInFile: string[];
  // Options of the file that are a list, whose numbers the catalog does not translate.
  untranslated: { key: string; numbers: number[] }[];
}

// Compares the options of a SandboxVars.lua with the catalog. It looks at keys and at the numbers
// of the lists, never at the value of an option.
export function compareWithFile(
  entries: readonly LuaEntry[],
  catalog: Catalog = defaultCatalog,
): CatalogReport {
  const inFile = new Set(entries.map((entry) => entry.path));
  const report: CatalogReport = { notInCatalog: [], notInFile: [], untranslated: [] };

  for (const entry of entries) {
    const described = catalog.entryOf(entry.path);
    if (described === undefined) {
      report.notInCatalog.push(entry.path);
      continue;
    }
    const choices = entry.meta.choices;
    if (choices === undefined) continue;
    const labels = labelsOf(described);
    const numbers = choices.map((choice) => choice.value).filter((number) => !labels?.[number]);
    if (numbers.length > 0) report.untranslated.push({ key: entry.path, numbers });
  }
  for (const described of catalog.entries) {
    if (!inFile.has(described.key)) report.notInFile.push(described.key);
  }
  return report;
}

function section(title: string, lines: string[]): string[] {
  return [`${title} (${lines.length})`, ...lines.map((line) => `  ${line}`), ''];
}

// Only names of keys and numbers of lists.
export function formatReport(report: CatalogReport): string {
  return [
    ...section('Chaves do arquivo sem entrada no catálogo', report.notInCatalog),
    ...section('Chaves do catálogo que o arquivo não tem', report.notInFile),
    ...section(
      'Listas com números sem rótulo em português',
      report.untranslated.map(({ key, numbers }) => `${key}: ${numbers.join(', ')}`),
    ),
  ].join('\n');
}

// The report for the text of a SandboxVars.lua. Throws LuaError when the file cannot be read.
export const reportFor = (text: string, catalog: Catalog = defaultCatalog): string =>
  formatReport(compareWithFile(readSandboxVars(text), catalog));
