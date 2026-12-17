import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/primitives/select';
import { Switch } from '@/shared/ui/primitives/switch';
import { cn } from '@/shared/utils/cn';

import { labelOf, numberError, rangeText } from '../logic';
import type { SettingValue, WorldSetting } from '../types';

import { NumberSetting } from './NumberSetting';

interface SettingControlProps {
  setting: WorldSetting;
  value: SettingValue;
  onChange: (value: SettingValue) => void;
}

const TEXT_FIELD =
  'w-full rounded-[8px] border border-border-strong bg-surface-1 px-3 py-[9px] font-mono text-[13px] outline-none placeholder:text-text-subtle focus:border-text focus:shadow-field-focus focus-visible:shadow-field-focus';

// The field of a row, by the kind of the option: Select, Switch, NumberField, TextField or the
// hatched box of a read-only value.
export function SettingControl({ setting, value, onChange }: SettingControlProps) {
  const { name, kind } = setting;

  if (kind === 'enum') {
    return (
      <Select value={String(value)} onValueChange={onChange}>
        <SelectTrigger aria-label={name}>
          <SelectValue>
            {labelOf(setting, value)}
            {setting.default !== undefined &&
              String(value) === String(setting.default) &&
              ' (padrão)'}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {(setting.choices ?? []).map((choice) => (
            <SelectItem
              key={choice.value}
              value={choice.value}
              isDefault={choice.value === String(setting.default)}
            >
              {choice.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }

  if (kind === 'bool') {
    return (
      <Switch
        aria-label={name}
        checked={value === true}
        onCheckedChange={onChange}
        labelPlacement="end"
        className="gap-2.5 text-[13.5px] text-text-soft"
      />
    );
  }

  if (kind === 'int' || kind === 'float') {
    return (
      <NumberSetting
        name={name}
        value={String(value)}
        unit={setting.unit}
        error={numberError(setting, value)}
        range={rangeText(setting)}
        onChange={onChange}
      />
    );
  }

  if (kind === 'text') {
    return (
      <div>
        <input
          type="text"
          aria-label={name}
          autoComplete="off"
          spellCheck={false}
          value={String(value)}
          placeholder={setting.placeholder}
          onChange={(event) => {
            onChange(event.target.value);
          }}
          className={TEXT_FIELD}
        />
        {setting.hint && <p className="mt-[5px] text-[11.5px] text-text-muted">{setting.hint}</p>}
      </div>
    );
  }

  return (
    <input
      type="text"
      readOnly
      aria-label={name}
      value={String(value)}
      className={cn(
        'w-full rounded-[8px] border border-dashed border-border-strong px-3 py-[9px] font-mono text-sm font-medium text-text-soft outline-none',
        'bg-[repeating-linear-gradient(-45deg,var(--dz-surface-sunken)_0_6px,var(--dz-hatch-locked)_6px_12px)]',
      )}
    />
  );
}
