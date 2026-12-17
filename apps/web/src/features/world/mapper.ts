import type {
  SettingValue as ApiValue,
  WorldCategory as ApiCategory,
  WorldChange,
  WorldGroup as ApiGroup,
  WorldResponse,
  WorldSetting as ApiSetting,
} from '@dz/shared';

import { parseDecimalInput } from '@/shared/utils/number-input';

import type { SettingValue, WorldCatalog, WorldCategory, WorldGroup, WorldSetting } from './types';

// The API speaks in raw values (the number of a list, a decimal, a boolean); the screen works with
// the text as the person reads it ("1,00"). Everything converts here, at the border, so the rest
// of the screen never sees the file's numbers.

// A decimal keeps every digit it has; only the pt-BR comma and the two minimum places of a decimal
// are added.
const MAX_DECIMALS = 12;

export function formatNumber(value: number, whole: boolean): string {
  return value.toLocaleString('pt-BR', {
    useGrouping: false,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: MAX_DECIMALS,
  });
}

function textOf(setting: ApiSetting, value: ApiValue): SettingValue {
  if (setting.readOnly) return String(value);
  if (setting.kind === 'bool') return value === true;
  // The value of a list is the number of the file as text; the label is shown by the control.
  if (setting.kind === 'enum') return String(value);
  if (setting.kind === 'int' || setting.kind === 'float') {
    return typeof value === 'number' ? formatNumber(value, setting.kind === 'int') : String(value);
  }
  return String(value);
}

function groupOf(group: ApiGroup, byKey: ReadonlyMap<string, ApiSetting>): WorldGroup {
  return { ...group, settings: group.settings.map((setting) => settingOf(setting, byKey)) };
}

function settingOf(setting: ApiSetting, byKey: ReadonlyMap<string, ApiSetting>): WorldSetting {
  const locked = setting.readOnly !== undefined;
  const driven = setting.drives ? byKey.get(setting.drives.key) : undefined;

  return {
    key: setting.key,
    name: setting.name,
    help: setting.help,
    kind: locked ? 'locked' : setting.kind,
    value: textOf(setting, setting.value),
    default: setting.default === undefined || locked ? undefined : textOf(setting, setting.default),
    choices: setting.choices?.map(({ value, label }) => ({ value: String(value), label })),
    min: setting.min,
    max: setting.max,
    unit: setting.unit,
    hint: setting.hint,
    caution: setting.caution,
    readOnlyReason: setting.readOnly?.reason,
    undescribed: setting.undescribed,
    link: setting.drives
      ? `Mudar também muda ${driven?.name ?? setting.drives.key}, logo abaixo.`
      : undefined,
    drives: setting.drives && {
      key: setting.drives.key,
      values: Object.fromEntries(
        Object.entries(setting.drives.values).map(([choice, value]) => [
          choice,
          formatNumber(value, driven?.kind === 'int'),
        ]),
      ),
    },
    drivenBy: setting.drivenBy && {
      key: setting.drivenBy.key,
      name: setting.drivenBy.name,
      exceptValue: String(setting.drivenBy.exceptValue),
    },
    pending: setting.pending && {
      changeId: setting.pending.changeId,
      author: setting.pending.author,
      value: textOf(setting, setting.pending.value),
      at: setting.pending.createdAt,
    },
    modifiedBy: setting.lastChange?.author,
  };
}

function categoryOf(category: ApiCategory, byKey: ReadonlyMap<string, ApiSetting>): WorldCategory {
  return {
    id: category.id,
    name: category.name,
    count: category.count,
    note: category.note,
    groups: category.groups.map((group) => groupOf(group, byKey)),
  };
}

export function toCatalog(response: WorldResponse): WorldCatalog {
  const byKey = new Map(
    response.categories.flatMap(({ groups }) =>
      groups.flatMap(({ settings }) => settings.map((setting) => [setting.key, setting] as const)),
    ),
  );

  return { categories: response.categories.map((category) => categoryOf(category, byKey)) };
}

function wireValueOf(setting: WorldSetting, value: SettingValue): WorldChange['value'] | null {
  if (setting.kind === 'locked') return null;
  if (setting.kind === 'bool') return value === true;
  if (setting.kind === 'enum') return Number(value);
  if (setting.kind === 'int' || setting.kind === 'float') {
    const parsed = parseDecimalInput(String(value), MAX_DECIMALS);
    return parsed.ok ? parsed.value : null;
  }
  return String(value);
}

// The edits (what the person typed) as the body of POST /api/world/changes.
export function toWireChanges(
  settings: readonly WorldSetting[],
  edits: Readonly<Record<string, SettingValue>>,
): WorldChange[] {
  return Object.entries(edits).flatMap(([key, value]) => {
    const setting = settings.find((candidate) => candidate.key === key);
    const wire = setting ? wireValueOf(setting, value) : null;
    return wire === null ? [] : [{ key, value: wire }];
  });
}
