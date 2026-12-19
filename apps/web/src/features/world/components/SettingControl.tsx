import { useId } from 'react';

import { ErrorMarkIcon } from '@/shared/ui/icons';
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
  // What the server said is wrong with this option; the number field also shows its own error.
  serverError?: string;
  // The Operador sees the value and cannot change it.
  disabled?: boolean;
  onChange: (value: SettingValue) => void;
}

const TEXT_FIELD =
  'w-full rounded-[8px] border border-border-strong bg-surface-1 px-3 py-[9px] font-mono text-[13px] outline-none placeholder:text-text-subtle focus:border-text focus:shadow-field-focus focus-visible:shadow-field-focus';

// The field of a row, by the kind of the option: Select, Switch, NumberField, TextField or the
// hatched box of a read-only value. An error of the server is tied to the field with
// aria-invalid and aria-describedby, as the number field does with its own.
export function SettingControl({
  setting,
  value,
  serverError,
  disabled = false,
  onChange,
}: SettingControlProps) {
  const { name, kind } = setting;
  const messageId = useId();
  const aria = serverError
    ? ({ 'aria-invalid': true, 'aria-describedby': messageId } as const)
    : {};

  if (kind === 'int' || kind === 'float') {
    return (
      <NumberSetting
        name={name}
        value={String(value)}
        unit={setting.unit}
        error={numberError(setting, value) ?? serverError ?? null}
        range={rangeText(setting)}
        disabled={disabled}
        onChange={onChange}
      />
    );
  }

  let field;
  if (kind === 'enum') {
    field = (
      <Select value={String(value)} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger aria-label={name} {...aria}>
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
  } else if (kind === 'bool') {
    field = (
      <Switch
        aria-label={name}
        {...aria}
        checked={value === true}
        disabled={disabled}
        onCheckedChange={onChange}
        labelPlacement="end"
        className="gap-2.5 text-[13.5px] text-text-soft"
      />
    );
  } else if (kind === 'text') {
    field = (
      <div>
        <input
          type="text"
          aria-label={name}
          {...aria}
          autoComplete="off"
          spellCheck={false}
          value={String(value)}
          disabled={disabled}
          placeholder={setting.placeholder}
          onChange={(event) => {
            onChange(event.target.value);
          }}
          className={cn(TEXT_FIELD, serverError && 'border-danger')}
        />
        {setting.hint && !serverError && (
          <p className="mt-[5px] text-[11.5px] text-text-muted">{setting.hint}</p>
        )}
      </div>
    );
  } else {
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

  return (
    <div>
      {field}
      {serverError && (
        <p
          id={messageId}
          role="alert"
          className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-state-fault-fg"
        >
          <ErrorMarkIcon size={12} />
          {serverError}
        </p>
      )}
    </div>
  );
}
