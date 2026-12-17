import { SANDBOX_KEY_PATTERN, WORLD_CATEGORY_IDS } from '@dz/shared';
import { COMMON_LIST_NAMES } from './lists';
import { ALLOWED_UNITS, type CatalogEntry } from './types';

export type IntegrityRule =
  | 'DUPLICATE_KEY'
  | 'INVALID_KEY'
  | 'INVALID_CATEGORY'
  | 'WRONG_CATEGORY_FILE'
  | 'EMPTY_NAME'
  | 'INVALID_HELP'
  | 'INVALID_UNIT'
  | 'INVALID_HINT'
  | 'LIST_AND_LABELS'
  | 'UNKNOWN_LIST'
  | 'INVALID_LABELS'
  | 'FORBIDDEN_TEXT';

export interface IntegrityProblem {
  rule: IntegrityRule;
  key: string;
}

// The Specs forbid it: a change waits for the next time the game starts, it is not "waiting for a
// restart".
const FORBIDDEN_TEXT = /aguardando\s+rein[ií]cio/i;
const EMOJI = /\p{Extended_Pictographic}/u;
// A second sentence: a stop followed by a space and a capital letter.
const SECOND_SENTENCE = /[.!?]["')\]]*\s+\p{Lu}/u;
const LIST_NUMBER = /^-?\d+$/;

function helpProblem(help: string): boolean {
  if (help.trim() !== help || !help.endsWith('.')) return true;
  if (/[\r\n<]/.test(help) || EMOJI.test(help)) return true;
  return SECOND_SENTENCE.test(help);
}

function labelsProblem(labels: Readonly<Record<string, unknown>>): boolean {
  const pairs = Object.entries(labels);
  if (pairs.length === 0) return true;
  return pairs.some(
    ([number, label]) =>
      !LIST_NUMBER.test(number) ||
      typeof label !== 'string' ||
      label.trim() === '' ||
      /[\r\n<]/.test(label),
  );
}

function textsOf(entry: CatalogEntry): string[] {
  return [entry.name, entry.help, entry.hint ?? '', ...Object.values(entry.labels ?? {})];
}

// The problems of one entry; `file` is the category of the file the entry was written in.
function problemsOf(entry: CatalogEntry, file: string): IntegrityRule[] {
  const rules: IntegrityRule[] = [];
  const add = (broken: boolean, rule: IntegrityRule) => {
    if (broken) rules.push(rule);
  };
  const { key } = entry;

  add(!SANDBOX_KEY_PATTERN.test(key), 'INVALID_KEY');
  add(!(WORLD_CATEGORY_IDS as readonly string[]).includes(entry.category), 'INVALID_CATEGORY');
  add(entry.category !== file, 'WRONG_CATEGORY_FILE');
  add(typeof entry.name !== 'string' || entry.name.trim() === '', 'EMPTY_NAME');
  add(typeof entry.help !== 'string' || helpProblem(entry.help), 'INVALID_HELP');
  add(
    entry.unit !== undefined && !(ALLOWED_UNITS as readonly string[]).includes(entry.unit),
    'INVALID_UNIT',
  );
  add(
    entry.hint !== undefined && (entry.hint.trim() === '' || /[\r\n]/.test(entry.hint)),
    'INVALID_HINT',
  );
  add(entry.list !== undefined && entry.labels !== undefined, 'LIST_AND_LABELS');
  add(entry.list !== undefined && !COMMON_LIST_NAMES.includes(entry.list), 'UNKNOWN_LIST');
  add(entry.labels !== undefined && labelsProblem(entry.labels), 'INVALID_LABELS');
  add(
    textsOf(entry).some((text) => FORBIDDEN_TEXT.test(text)),
    'FORBIDDEN_TEXT',
  );
  return rules;
}

// Checks every entry of the catalog, given as the entries of each category file. Returns what is
// wrong, never throws: an empty list means the catalog is good.
export function checkCatalog(
  byCategoryFile: Readonly<Record<string, readonly CatalogEntry[]>>,
): IntegrityProblem[] {
  const problems: IntegrityProblem[] = [];
  const seen = new Set<string>();

  for (const [file, entries] of Object.entries(byCategoryFile)) {
    for (const entry of entries) {
      if (seen.has(entry.key)) problems.push({ rule: 'DUPLICATE_KEY', key: entry.key });
      seen.add(entry.key);
      for (const rule of problemsOf(entry, file)) problems.push({ rule, key: entry.key });
    }
  }
  return problems;
}
