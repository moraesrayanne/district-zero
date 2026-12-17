import { parseDecimalInput } from '@/shared/utils/number-input';

import type { SettingValue, WorldCategory, WorldConflict, WorldGroup, WorldSetting } from './types';

// What the person has typed and not saved yet: only the options whose value differs from the
// saved one.
export type Edits = Record<string, SettingValue>;

export interface DiffEntry {
  key: string;
  name: string;
  before: string;
  after: string;
  // The value moved because another option moved (the multiplier follows the population).
  linked: boolean;
}

const MAX_DECIMALS = 3;

export function isNumeric(setting: WorldSetting): boolean {
  return setting.kind === 'int' || setting.kind === 'float';
}

// "Alterado": the value is not the one the game ships with. A read-only option is never altered.
export function isChanged(setting: WorldSetting, value: SettingValue): boolean {
  if (setting.kind === 'locked' || setting.default === undefined) return false;
  return String(value) !== String(setting.default);
}

// The text of a list option: the value is the number of the file, the label is what the person reads.
export function labelOf(setting: WorldSetting, value: SettingValue): string {
  return setting.choices?.find((choice) => choice.value === String(value))?.label ?? String(value);
}

// How a value reads in the review and next to the default: "Sim", "300 zumbis", "Normal".
export function formatValue(setting: WorldSetting, value: SettingValue): string {
  if (setting.kind === 'bool') return value ? 'Sim' : 'Não';
  if (setting.kind === 'enum') return labelOf(setting, value);
  if (setting.unit && isNumeric(setting)) return `${String(value)} ${setting.unit}`;
  return String(value);
}

function formatBound(setting: WorldSetting, bound: number): string {
  return bound.toLocaleString('pt-BR', {
    maximumFractionDigits: MAX_DECIMALS,
    minimumFractionDigits: setting.kind === 'float' ? 2 : 0,
  });
}

// "Entre 0 e 5.000": whole numbers show no decimals, decimals show at least two.
export function rangeText(setting: WorldSetting): string {
  const { min, max } = setting;
  if (min === undefined || max === undefined) return setting.hint ?? '';
  return `Entre ${formatBound(setting, min)} e ${formatBound(setting, max)}`;
}

// The value follows another option the person just changed to something that is not the usual one.
export function isLinkedEdit(setting: WorldSetting, edits: Edits): boolean {
  const driver = setting.drivenBy;
  if (!driver || edits[setting.key] === undefined) return false;
  return edits[driver.key] !== undefined && edits[driver.key] !== driver.exceptValue;
}

// Another person has a change waiting on an option this person edited. `me` is the id of the
// signed-in user; with no session known there is nothing to compare, and the server decides.
export function conflictOf(
  setting: WorldSetting,
  edits: Edits,
  me: number | null,
): WorldConflict | undefined {
  const { pending } = setting;
  if (!pending || edits[setting.key] === undefined || me === null) return undefined;
  if (pending.author.kind === 'user' && pending.author.id === me) return undefined;
  return {
    key: setting.key,
    name: setting.name,
    author: pending.author,
    value: formatValue(setting, pending.value),
    at: pending.at,
  };
}

// What the API says is wrong with a value (its `reason`), in the words of the screen.
export function problemMessage(setting: WorldSetting, reason: string): string {
  const { min, max } = setting;
  const range =
    min !== undefined && max !== undefined
      ? `Use um valor entre ${formatBound(setting, min)} e ${formatBound(setting, max)}.`
      : null;

  if (reason === 'min' || reason === 'max') {
    if (range) return range;
    return reason === 'min'
      ? 'O valor é menor do que o jogo aceita.'
      : 'O valor é maior do que o jogo aceita.';
  }
  if (reason === 'decimals') {
    return setting.kind === 'int' ? 'Use um número inteiro.' : 'Use menos casas decimais.';
  }
  if (reason === 'choice') return 'Escolha um dos valores da lista.';
  if (reason === 'text') return 'Esse texto tem caracteres que o jogo não aceita.';
  return 'O jogo não aceita esse valor para esta opção.';
}

// The message under a number that cannot be saved, or null when it can.
export function numberError(setting: WorldSetting, value: SettingValue): string | null {
  const { min, max } = setting;
  if (!isNumeric(setting) || min === undefined || max === undefined) return null;

  const range = `Use um valor entre ${formatBound(setting, min)} e ${formatBound(setting, max)}.`;
  const whole = setting.kind === 'int';
  const parsed = parseDecimalInput(String(value), whole ? 0 : MAX_DECIMALS);
  if (!parsed.ok) return whole && parsed.reason === 'decimals' ? 'Use um número inteiro.' : range;
  if (parsed.value === null || parsed.value < min || parsed.value > max) return range;
  return null;
}

export function settingsOf(categories: WorldCategory[]): WorldSetting[] {
  return categories.flatMap(({ groups }) => groups.flatMap(({ settings }) => settings));
}

// The search looks in the name in Portuguese, in the technical key and in the description.
export function matchesQuery(setting: WorldSetting, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [setting.name, setting.key, setting.help ?? ''].some((text) =>
    text.toLowerCase().includes(needle),
  );
}

// Puts a new value in the edits. An option tied to another (the population and its multiplier)
// moves the other with it; a value equal to the saved one is not an edit at all.
export function applyEdit(
  settings: WorldSetting[],
  saved: (setting: WorldSetting) => SettingValue,
  edits: Edits,
  key: string,
  value: SettingValue,
): Edits {
  const next = { ...edits };
  const set = (target: WorldSetting, wanted: SettingValue) => {
    if (String(wanted) === String(saved(target))) delete next[target.key];
    else next[target.key] = wanted;
  };

  const setting = settings.find((candidate) => candidate.key === key);
  if (!setting) return edits;
  set(setting, value);

  const driven =
    setting.drives && settings.find((candidate) => candidate.key === setting.drives?.key);
  const drivenValue = setting.drives?.values[String(value)];
  if (driven && drivenValue !== undefined) set(driven, drivenValue);
  return next;
}

export function describeEdits(
  settings: WorldSetting[],
  saved: (setting: WorldSetting) => SettingValue,
  edits: Edits,
): DiffEntry[] {
  return settings.flatMap((setting) => {
    const after = edits[setting.key];
    if (after === undefined) return [];
    return [
      {
        key: setting.key,
        name: setting.name,
        before: formatValue(setting, saved(setting)),
        after: formatValue(setting, after),
        linked: isLinkedEdit(setting, edits),
      },
    ];
  });
}

export function visibleGroups(
  category: WorldCategory,
  show: (setting: WorldSetting) => boolean,
  filtering: boolean,
): WorldGroup[] {
  return category.groups
    .map((group) => ({ ...group, settings: group.settings.filter(show) }))
    .filter((group) => group.settings.length > 0 || (Boolean(group.emptyNote) && !filtering));
}

export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}
